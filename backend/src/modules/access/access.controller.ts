import type { Request, Response } from 'express';
import { parse } from '../../middleware/validate.js';
import { authOf } from '../../shared/authContext.js';
import { producersService } from '../producers/producers.service.js';
import { EnterWorkshopBody } from './access.schemas.js';
import { accessService } from './access.service.js';

export const accessController = {
  async enter(req: Request, res: Response): Promise<void> {
    const { code } = parse(EnterWorkshopBody, req.body);
    const session = await accessService.enterWorkshop(code);
    const me = await producersService.me(session.producerId);
    res.status(200).json({
      session_token: session.sessionToken,
      expires_at: session.expiresAt.toISOString(),
      ...me,
    });
  },

  async logout(req: Request, res: Response): Promise<void> {
    await accessService.logout(authOf(req));
    res.status(204).end();
  },
};
