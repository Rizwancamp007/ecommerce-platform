import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateRegister({ name, email, password } = {}) {
  if (!name || String(name).trim().length < 2) {
    return "Please enter your name";
  }
  if (String(name).trim().length > 60) {
    return "Name is too long";
  }
  if (!email || !EMAIL_RE.test(String(email).trim())) {
    return "Please enter a valid email address";
  }
  if (!password || String(password).length < 8) {
    return "Password must be at least 8 characters";
  }
  return null;
}

export function validateLogin({ email, password } = {}) {
  if (!email || !EMAIL_RE.test(String(email).trim())) {
    return "Please enter a valid email address";
  }
  if (!password) {
    return "Please enter your password";
  }
  return null;
}

export async function hashPassword(password) {
  return bcrypt.hash(String(password), 10);
}

export async function checkPassword(password, passwordHash) {
  return bcrypt.compare(String(password), passwordHash);
}

function secret() {
  const value = process.env.JWT_SECRET;
  if (!value) {
    throw new Error("JWT_SECRET is not set");
  }
  return value;
}

export function signToken(user) {
  return jwt.sign(
    { sub: String(user.id ?? user._id), role: user.role },
    secret(),
    { expiresIn: "7d" }
  );
}

export function verifyToken(token) {
  return jwt.verify(token, secret());
}
