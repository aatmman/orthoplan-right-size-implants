"""Core domain modules for the Right-Size Implant Kits prototype."""

SCHEMA_VERSION = "1.0"
DEMO_MEASUREMENT_LABEL = "approximate, demo-grade"
CLINICAL_DISCLAIMER = "Decision-support prototype, not for clinical use"
BIPLANAR_REQUIREMENT_NOTICE = (
    "3D bone reconstruction requires Biplanar X-rays (AP + Lateral) or CT/MRI. "
    "True 3D geometry cannot be reconstructed from a single X-ray."
)

__all__ = [
    "SCHEMA_VERSION",
    "DEMO_MEASUREMENT_LABEL",
    "CLINICAL_DISCLAIMER",
    "BIPLANAR_REQUIREMENT_NOTICE",
]
