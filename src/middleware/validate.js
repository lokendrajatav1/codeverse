const AppError = require('../utils/AppError');

/**
 * Validate request body, params, and/or query against Zod schemas.
 * Stores sanitized output on req.validated without mutating Express 5 read-only getters.
 * @param {{ body?: import('zod').ZodTypeAny, params?: import('zod').ZodTypeAny, query?: import('zod').ZodTypeAny }} schemas
 */
function validate(schemas) {
  return (req, _res, next) => {
    const validated = {};
    const errors = [];

    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      if (!schema) {
        continue;
      }
      const result = schema.safeParse(req[part] ?? {});
      if (!result.success) {
        for (const issue of result.error.issues) {
          errors.push({
            location: part,
            field: issue.path.join('.') || part,
            message: issue.message,
          });
        }
      } else {
        validated[part] = result.data;
      }
    }

    if (errors.length > 0) {
      return next(new AppError('Validation failed.', 400, errors));
    }

    req.validated = validated;
    return next();
  };
}

module.exports = validate;
