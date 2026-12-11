import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../../core/config.ts';
import { AppError } from '../../core/errors.ts';
import {
  hashPassword,
  signSessionToken,
  verifyPassword,
  type UserRole,
} from '../../core/security.ts';
import { DEMO_IDS } from '../../db/seed.ts';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';

export function createAuthRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/auth/status', (_req, res) => {
    const adminRow = db
      .prepare('SELECT password_hash FROM users WHERE id = ?')
      .get(DEMO_IDS.adminId) as { password_hash: string } | undefined;

    const envOverride = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    const adminClaimed = envOverride || Boolean(adminRow && adminRow.password_hash.length > 0);

    res.json({
      demo_mode: config.demoMode,
      admin_claimed: adminClaimed,
      llm_enabled: config.llmEnabled,
    });
  });

  // One-time admin password claim when ADMIN_PASSCODE env is unset and admin has no hash yet
  router.post('/auth/setup', (req, res, next) => {
    try {
      const { password } = (req.body || {}) as { password?: string };
      if (!password || password.length < 8) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Admin password must be at least 8 characters.');
      }
      if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0) {
        throw new AppError(409, 'ADMIN_ALREADY_CONFIGURED', 'Admin passcode is managed by environment configuration.');
      }

      const adminRow = db
        .prepare('SELECT id, email, display_name, role, password_hash FROM users WHERE id = ?')
        .get(DEMO_IDS.adminId) as
        | { id: string; email: string; display_name: string; role: UserRole; password_hash: string }
        | undefined;

      if (!adminRow) {
        throw new AppError(500, 'SEED_MISSING', 'Default admin account is not initialized.');
      }
      if (adminRow.password_hash.length > 0) {
        throw new AppError(409, 'ADMIN_ALREADY_CLAIMED', 'Admin password has already been claimed.');
      }

      const newHash = hashPassword(password);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?').run(
        newHash,
        adminRow.id,
        ''
      );

      const token = signSessionToken({
        sub: adminRow.id,
        email: adminRow.email,
        display_name: adminRow.display_name,
        role: adminRow.role,
        is_demo: false,
      });

      res.status(201).json({
        access_token: token,
        user: {
          id: adminRow.id,
          email: adminRow.email,
          display_name: adminRow.display_name,
          role: adminRow.role,
          is_demo: false,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/login', (req, res, next) => {
    try {
      const { email, password } = (req.body || {}) as { email?: string; password?: string };
      if (!email || !password) {
        throw new AppError(400, 'INVALID_INPUT', 'Email and password are required.');
      }

      const user = db
        .prepare('SELECT id, email, display_name, password_hash, role, is_active FROM users WHERE email = ?')
        .get(email.trim().toLowerCase()) as
        | {
            id: string;
            email: string;
            display_name: string;
            password_hash: string;
            role: UserRole;
            is_active: number;
          }
        | undefined;

      if (!user || user.is_active !== 1) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
      }

      let valid = false;
      const envAdminPass = process.env.ADMIN_PASSCODE?.trim();
      if (user.role === 'admin' && envAdminPass) {
        valid = password === envAdminPass;
      } else {
        valid = verifyPassword(password, user.password_hash);
      }

      if (!valid) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
      }

      const token = signSessionToken({
        sub: user.id,
        email: user.email,
        display_name: user.display_name,
        role: user.role,
        is_demo: false,
      });

      res.json({
        access_token: token,
        user: {
          id: user.id,
          email: user.email,
          display_name: user.display_name,
          role: user.role,
          is_demo: false,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Prototype demo workspace entry (enabled when DEMO_MODE=true; no hardcoded passwords)
  router.post('/auth/demo', (req, res, next) => {
    try {
      if (!config.demoMode) {
        throw new AppError(403, 'DEMO_DISABLED', 'Demo workspace sign-in is disabled.');
      }
      const { role } = (req.body || {}) as { role?: UserRole };
      const targetRole: UserRole = role === 'admin' || role === 'analyst' || role === 'reviewer' ? role : 'reviewer';

      const targetId =
        targetRole === 'admin'
          ? DEMO_IDS.adminId
          : targetRole === 'analyst'
            ? DEMO_IDS.analystId
            : DEMO_IDS.reviewerId;

      const user = db
        .prepare('SELECT id, email, display_name, role, is_active FROM users WHERE id = ?')
        .get(targetId) as
        | { id: string; email: string; display_name: string; role: UserRole; is_active: number }
        | undefined;

      if (!user || user.is_active !== 1) {
        throw new AppError(404, 'DEMO_USER_MISSING', 'Demo user account is unavailable.');
      }

      const token = signSessionToken({
        sub: user.id,
        email: user.email,
        display_name: user.display_name,
        role: user.role,
        is_demo: true,
      });

      res.json({
        access_token: token,
        user: {
          id: user.id,
          email: user.email,
          display_name: user.display_name,
          role: user.role,
          is_demo: true,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/auth/me', requireAuth(db), (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  router.post('/auth/logout', (_req, res) => {
    res.json({ status: 'ok' });
  });

  return router;
}
