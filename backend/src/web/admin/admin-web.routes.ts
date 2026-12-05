import { Router, type Request, type Response, type NextFunction } from 'express';
import {
  ADMIN_BOOTSTRAP_HTML,
  ADMIN_BOOTSTRAP_CLIENT_JS,
} from './admin-bootstrap.assets.js';
import {
  ADMIN_DASHBOARD_CSP,
  ADMIN_DASHBOARD_HTML,
  ADMIN_DASHBOARD_CSS,
  ADMIN_DASHBOARD_CLIENT_JS,
} from './admin-dashboard.assets.js';

export const adminWebRouter = Router();

function applyAdminSecurityHeaders(res: Response): void {
  res.setHeader('Content-Security-Policy', ADMIN_DASHBOARD_CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
}

adminWebRouter.use((_req: Request, res: Response, next: NextFunction) => {
  applyAdminSecurityHeaders(res);
  next();
});

adminWebRouter.get('/', (_req: Request, res: Response) => {
  res.status(200).type('html').send(ADMIN_DASHBOARD_HTML);
});

adminWebRouter.get('/setup', (_req: Request, res: Response) => {
  res.status(200).type('html').send(ADMIN_BOOTSTRAP_HTML);
});

adminWebRouter.get('/setup.js', (_req: Request, res: Response) => {
  res.status(200).type('application/javascript; charset=utf-8').send(ADMIN_BOOTSTRAP_CLIENT_JS);
});

adminWebRouter.get('/styles.css', (_req: Request, res: Response) => {
  res.status(200).type('text/css; charset=utf-8').send(ADMIN_DASHBOARD_CSS);
});

adminWebRouter.get('/app.js', (_req: Request, res: Response) => {
  res.status(200).type('application/javascript; charset=utf-8').send(ADMIN_DASHBOARD_CLIENT_JS);
});
