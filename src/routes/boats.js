const express = require('express');

module.exports = function boatRoutes(controllers) {
  const router = express.Router();
  const { boat } = controllers;

  router.get('/bateau', boat.renderBoatsPage);
  router.get('/bateau/nouveau', boat.redirectNewBoat);
  router.get('/bateau/fiches/:id/pdf', boat.handleBoatFichePdf);
  router.get('/bateau/:id/modifier', boat.redirectEditBoat);
  router.post('/bateau', boat.createBoat);
  router.post('/bateau/:id', boat.updateBoat);
  router.delete('/bateau/:id', boat.deleteBoat);

  return router;
};
