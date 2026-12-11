"""Load NAAMII xrayto3D-benchmark checkpoints with the *exact* upstream architectures.

The upstream package `XrayTo3DShape` cannot be imported on current MONAI (its __init__ pulls in
`monai.data.nifti_saver`, wandb, ...). We only need `XrayTo3DShape/architectures`, so we build a
minimal stub package and load those files directly from a checkout of
https://github.com/naamiinepal/xrayto3D-benchmark (GPL-3.0; not vendored here).
"""
from __future__ import annotations

import importlib.util
import os
import sys
import types
from pathlib import Path

import torch
from torch import nn

UPSTREAM = Path(os.environ.get(
    "XRAYTO3D_REPO", Path(__file__).resolve().parent / "third_party" / "xrayto3D-benchmark"))

# models that take a 2-channel 3D volume (AP repeated along axis 1 / LAT along axis 3 of B,C,D,H,W)
VOLUME_INPUT = {"AttentionUnet", "SwinUNETR", "UNETR", "UNet"}
# models that take the two 2D images separately
PARALLEL_HEADS = {"TwoDPermuteConcat", "TwoDPermuteConcatModel", "MultiScale2DPermuteConcat",
                  "OneDConcat", "OneDConcatModel"}


def _load_architectures():
    if "XrayTo3DShape.architectures" in sys.modules:
        return sys.modules["XrayTo3DShape.architectures"]
    root = UPSTREAM / "XrayTo3DShape"
    if not root.exists():
        raise FileNotFoundError(f"clone xrayto3D-benchmark to {UPSTREAM} or set XRAYTO3D_REPO")
    pkg = types.ModuleType("XrayTo3DShape"); pkg.__path__ = [str(root)]
    utils = types.ModuleType("XrayTo3DShape.utils"); utils.__path__ = [str(root / "utils")]
    sys.modules["XrayTo3DShape"] = pkg; sys.modules["XrayTo3DShape.utils"] = utils
    spec = importlib.util.spec_from_file_location(
        "XrayTo3DShape.architectures", root / "architectures" / "__init__.py",
        submodule_search_locations=[str(root / "architectures")])
    mod = importlib.util.module_from_spec(spec)
    sys.modules["XrayTo3DShape.architectures"] = mod
    spec.loader.exec_module(mod)
    return mod


def _patch_attention_unet_merge(model: nn.Module) -> int:
    """MONAI>=1.2 AttentionLayer.merge has a PReLU (learnable). MONAI 1.1.0 (used for training)
    built the same block with no learnable activation parameters. Swap so the state_dict matches."""
    n = 0
    for m in model.modules():
        if hasattr(m, "merge") and hasattr(m.merge, "adn") and hasattr(m.merge.adn, "A"):
            m.merge.adn.A = nn.ReLU(); n += 1
    return n


def build(model_name: str, size: int = 128, cfg_size: int | None = None) -> nn.Module:
    """cfg_size: image size used to pick the upstream config (the older MultiScale2DPermuteConcat
    checkpoint was trained with the 64-config channel widths; it is fully convolutional)."""
    arch = _load_architectures()
    gm = sys.modules["XrayTo3DShape.architectures.get_model"]
    from monai.networks.nets import AttentionUnet, SwinUNETR, UNETR, UNet as MUNet
    cs = cfg_size or size
    if model_name == "AttentionUnet":
        model = AttentionUnet(**gm.get_attunet_config(False)); _patch_attention_unet_merge(model); return model
    if model_name == "UNet":
        return MUNet(**gm.get_unet_config(False))
    if model_name == "UNETR":
        return UNETR(**gm.get_unetr_config(size, False))
    if model_name == "SwinUNETR":
        import inspect
        cfg = gm.get_swinunetr_config(size, False)
        if "img_size" not in inspect.signature(SwinUNETR.__init__).parameters:
            cfg.pop("img_size")
        return SwinUNETR(**cfg)
    if model_name in ("TwoDPermuteConcat", "TwoDPermuteConcatModel"):
        return arch.TwoDPermuteConcat(**gm.get_2dconcatmodel_config(cs, False))
    if model_name in ("OneDConcat", "OneDConcatModel"):
        return arch.OneDConcat(**gm.get_1dconcatmodel_config(cs, False))
    if model_name == "MultiScale2DPermuteConcat":
        if cs == -1:   # older checkpoint: 5-level (64-config) encoder, decoder widths 8..128
            cfg = gm.get_multiscale2dconcatmodel_config(64, False)
            c = cfg["config"]; dec_out = [8, 16, 32, 64, 128]
            enc_in, n = c["encoder"]["in_channels"], c["encoder"]["encoder_count"]
            enc_out = [i + o * n for i, o in zip(enc_in, c["encoder"]["out_channels"])][::-1]
            c["decoder_2D"]["out_channels"] = dec_out
            c["decoder_2D"]["in_channels"] = [enc_out[0]] + [enc_out[i] + dec_out[i - 1] for i in range(1, len(enc_out))]
            return arch.MultiScale2DPermuteConcat(**cfg)
        return arch.MultiScale2DPermuteConcat(**gm.get_multiscale2dconcatmodel_config(cs, False))
    raise ValueError(model_name)


def load(ckpt_path: str | Path, model_name: str, device: str = "cpu", strict: bool = True):
    ck = torch.load(str(ckpt_path), map_location="cpu", weights_only=False)
    sd = ck["state_dict"] if "state_dict" in ck else ck
    sd = {k[len("model."):] if k.startswith("model.") else k: v for k, v in sd.items()}
    last = None
    for cfg_size in (128, 64, -1):            # try the 128 config first, then the 64-config widths
        model = build(model_name, cfg_size=cfg_size)
        try:
            res = model.load_state_dict(sd, strict=strict); break
        except RuntimeError as e:
            last = e
    else:
        raise last
    return model.to(device).eval(), res


@torch.no_grad()
def predict_logits(model: nn.Module, model_name: str, ap: torch.Tensor, lat: torch.Tensor) -> torch.Tensor:
    """ap, lat: (B,1,128,128) in *network frame* (after PILReader+rotate+resize+ScaleIntensity).
    Returns logits (B,1,128,128,128) in PIR voxel order."""
    k = ap.shape[-1]
    if model_name in VOLUME_INPUT:
        x = torch.cat([ap.unsqueeze(2).expand(-1, -1, k, -1, -1),
                       lat.unsqueeze(-1).expand(-1, -1, -1, -1, k)], 1).contiguous()
        return model(x)
    out = model(ap, lat)
    return out[0] if isinstance(out, (tuple, list)) else out
