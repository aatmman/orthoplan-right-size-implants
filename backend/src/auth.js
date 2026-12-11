// Password hashing (scrypt) and signed session tokens (HS256 JWT) using only node:crypto.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const SECRET_FILE = path.resolve(process.cwd(), "..", "data", ".jwt_secret");
const TOKEN_TTL_S = 12 * 3600;

function loadSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  try {
    return fs.readFileSync(SECRET_FILE, "utf8").trim();
  } catch {
    const s = crypto.randomBytes(48).toString("base64url");
    fs.mkdirSync(path.dirname(SECRET_FILE), { recursive: true });
    fs.writeFileSync(SECRET_FILE, s, { mode: 0o600 });
    return s;
  }
}
const SECRET = loadSecret();

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 32);
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export function verifyPassword(password, stored) {
  const [scheme, saltB64, hashB64] = String(stored || "").split("$");
  if (scheme !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64url");
  const actual = crypto.scryptSync(String(password), Buffer.from(saltB64, "base64url"), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
const sign = (data) => crypto.createHmac("sha256", SECRET).update(data).digest("base64url");

export function issueToken(user) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, org: user.org_id, role: user.role, iat: now, exp: now + TOKEN_TTL_S })}`;
  return `${body}.${sign(body)}`;
}

export function verifyToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const expected = sign(`${parts[0]}.${parts[1]}`);
  if (expected.length !== parts[2].length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts[2]))) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    if (!claims.exp || claims.exp < Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}

/** Express middleware factory: attaches req.user (fresh from DB) or answers 401. */
export function requireAuth(getUser) {
  return (req, res, next) => {
    const header = req.headers.authorization || "";
    const claims = verifyToken(header.startsWith("Bearer ") ? header.slice(7) : "");
    const user = claims && getUser(claims.sub);
    if (!user) return res.status(401).json({ error: "Please sign in again." });
    req.user = user;
    next();
  };
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user?.role)) return res.status(403).json({ error: "Your role cannot perform this action." });
    next();
  };
}
