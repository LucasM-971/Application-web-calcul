module.exports = function createErrorController(context) {
  const {
    errorPageDefaults,
    normalizeErrorStatus,
    renderErrorPage,
    payloadTooLargeMessage,
  } = context;

    function notFound(req, res) {
      return renderErrorPage(req, res, 404);
    }

    function handleExpressError(error, req, res, next) {
      if (res.headersSent) {
        return next(error);
      }

      const status = normalizeErrorStatus(error.status || error.statusCode);
      const defaults = errorPageDefaults[status] || errorPageDefaults[500];
      const message = status === 413
        ? payloadTooLargeMessage(req, error)
        : status >= 500
          ? defaults.message
          : error.publicMessage || error.message || defaults.message;

      console.error('Erreur ' + status + ' sur ' + req.method + ' ' + req.originalUrl + ':', error);
      return renderErrorPage(req, res, status, { message });
    }

  return {
    notFound,
    handleExpressError,
  };
};
