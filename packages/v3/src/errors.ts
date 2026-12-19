export type RequestPart = "params" | "query" | "headers" | "body";

export interface ValidationIssue {
    in: RequestPart;
    path: string;
    message: string;
}

/** Throw from a handler or a service to send an HTTP error response. */
export class HttpError extends Error {
    constructor(
        public readonly status: number,
        message: string,
        public readonly details?: Record<string, unknown>,
        /** Extra response headers, such as `WWW-Authenticate` or `Retry-After`. */
        public readonly headers?: Record<string, string>,
    ) {
        super(message);
        this.name = "HttpError";
    }

    toJSON(): Record<string, unknown> {
        return { error: this.message, ...this.details };
    }
}

export class ValidationError extends HttpError {
    constructor(public readonly issues: ValidationIssue[]) {
        super(400, "Validation failed", { issues });
        this.name = "ValidationError";
    }
}

export const BadRequest = (message = "Bad Request", details?: Record<string, unknown>) => new HttpError(400, message, details);
export const Unauthorized = (message = "Unauthorized") => new HttpError(401, message);
export const Forbidden = (message = "Forbidden") => new HttpError(403, message);
export const NotFound = (message = "Not Found") => new HttpError(404, message);
export const Conflict = (message = "Conflict") => new HttpError(409, message);
