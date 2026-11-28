const express = require('express');

module.exports = function measureExportRoutes(controllers) {
  const router = express.Router();
  const { measure } = controllers;

  router.get('/mesures/export/pdf', measure.handleMeasurePdfExport);
  router.get('/mesures/:id/pdf', measure.handleMeasureSlipPdf);
  router.post('/api/mesures/export/email', measure.handleMeasureEmailExport);
  router.post('/api/mesures/:id/email', measure.handleMeasureSlipEmail);

  return router;
};
