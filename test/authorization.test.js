import assert from "node:assert/strict";
import test from "node:test";
import jwt from "jsonwebtoken";
import { requireAdmin, requireStaff } from "../src/middleware/authorization.js";

const secret = "authorization-test-secret";
process.env.JWT_SECRET = secret;

function invoke(middleware, token) {
  const req = { headers: {} };
  if (token) req.headers.authorization = `Bearer ${token}`;
  const result = { statusCode: null, body: null, nextCalled: false };
  const res = {
    status(statusCode) {
      result.statusCode = statusCode;
      return this;
    },
    json(body) {
      result.body = body;
      return this;
    },
  };
  middleware(req, res, () => {
    result.nextCalled = true;
  });
  return { ...result, staff: req.staff };
}

function tokenFor(role, id = 1) {
  return jwt.sign({ id, role }, secret);
}

test("kasir dapat mengakses endpoint staf dan semua order", () => {
  const result = invoke(requireStaff, tokenFor("kasir"));

  assert.equal(result.nextCalled, true);
  assert.equal(result.staff.role, "kasir");
});

test("kasir ditolak dari endpoint admin", () => {
  const result = invoke(requireAdmin, tokenFor("kasir"));

  assert.equal(result.nextCalled, false);
  assert.equal(result.statusCode, 403);
});

test("admin dapat mengakses endpoint admin dan staf", () => {
  assert.equal(invoke(requireAdmin, tokenFor("admin")).nextCalled, true);
  assert.equal(invoke(requireStaff, tokenFor("admin")).nextCalled, true);
});

test("token hilang atau tidak valid ditolak", () => {
  assert.equal(invoke(requireStaff).statusCode, 401);
  assert.equal(invoke(requireStaff, "invalid-token").statusCode, 401);
  assert.equal(invoke(requireStaff, tokenFor("kasir", "1")).statusCode, 401);
});
