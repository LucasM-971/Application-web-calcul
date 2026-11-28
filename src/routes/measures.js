const express = require('express');

module.exports = function measureRoutes(controllers) {
  const router = express.Router();
  const { measure } = controllers;

  router.get('/mesures/new', measure.renderNewMeasureForm);
  router.get(['/mesures/:id/modifier', '/mesures/:id/edit'], measure.renderEditMeasureForm);
  router.get(['/mesures', '/list'], measure.renderMeasureList);
  router.post(['/mesures', '/api/mesures'], measure.createMeasure);
  router.post(['/mesures/:id', '/api/mesures/:id'], measure.updateMeasure);
  router.put('/api/mesures/:id', measure.updateMeasure);
  router.post('/api/mesures/:id/validation', measure.validateMeasure);
  router.delete('/api/mesures/:id', measure.deleteMeasure);

  return router;
};
