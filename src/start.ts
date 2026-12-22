import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from "@tanstack/react-start";
import { MAX_PASTED_CHARS } from "#/lib/recipe";

// Room for the longest pasted text once encoded as JSON in UTF-8.
const MAX_BODY_BYTES = MAX_PASTED_CHARS * 5;

/** Server functions buffer the whole body before validating it, so check first. */
const bodyLimitMiddleware = createMiddleware().server(({ next, request }) => {
  if (!request.body) {
    return next();
  }
  const length = request.headers.get("content-length");
  if (length === null) {
    return new Response("Length Required", { status: 411 });
  }
  if (Number(length) > MAX_BODY_BYTES) {
    return new Response("Payload Too Large", { status: 413 });
  }
  return next();
});

// Defining a start instance replaces the built-in CSRF check, so it's listed here.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  requestMiddleware: [csrfMiddleware, bodyLimitMiddleware],
}));
