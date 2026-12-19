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

/**
 * How error responses look. `"json"` (default): `{ "error": message, ...details }` as `application/json`.
 * `"problem"`: RFC 9457 problem details as `application/problem+json`: `{ type, title, status, detail, ...details }`.
 */
export type ErrorFormat = "json" | "problem";

const STATUS_TITLES: Record<number, string> = {
    400: "Bad Request",
    401: "Unauthorized",
    403: "Forbidden",
    404: "Not Found",
    405: "Method Not Allowed",
    409: "Conflict",
    413: "Content Too Large",
    415: "Unsupported Media Type",
    422: "Unprocessable Content",
    426: "Upgrade Required",
    429: "Too Many Requests",
    500: "Internal Server Error",
    503: "Service Unavailable",
};

/** The error body for a status and message, in the given format. */
export function errorBody(
    format: ErrorFormat | undefined,
    status: number,
    message: string,
    details?: Record<string, unknown>,
): Record<string, unknown> {
    if (format !== "problem") return { error: message, ...details };
    const title = STATUS_TITLES[status] ?? message;
    return {
        type: "about:blank",
        title,
        status,
        ...(message !== title && { detail: message }),
        ...details,
    };
}

/** A complete error response, with the right content type for the format. */
export function errorResponse(
    format: ErrorFormat | undefined,
    status: number,
    message: string,
    details?: Record<string, unknown>,
    headers?: Record<string, string>,
): Response {
    const response = Response.json(errorBody(format, status, message, details), { status, headers });
    if (format === "problem") response.headers.set("content-type", "application/problem+json");
    return response;
}

/** The response for an HttpError. */
export const httpErrorResponse = (format: ErrorFormat | undefined, error: HttpError): Response =>
    errorResponse(format, error.status, error.message, error.details, error.headers);

export const BadRequest = (message = "Bad Request", details?: Record<string, unknown>) => new HttpError(400, message, details);
export const Unauthorized = (message = "Unauthorized") => new HttpError(401, message);
export const Forbidden = (message = "Forbidden") => new HttpError(403, message);
export const NotFound = (message = "Not Found") => new HttpError(404, message);
export const Conflict = (message = "Conflict") => new HttpError(409, message);
