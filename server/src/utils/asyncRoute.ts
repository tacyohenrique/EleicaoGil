import type { NextFunction, Request, RequestHandler, Response } from "express";

// O Express 4 não encaminha rejeições de handlers assíncronos automaticamente.
export function asyncRoute<T = Request>(handler: (req: T, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    handler(req as T, res, next).catch(next);
  };
}
