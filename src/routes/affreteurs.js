const express = require('express');

module.exports = function affreteurRoutes(controllers) {
  const router = express.Router();
  const { affreteur } = controllers;

  router.get('/affreteurs', affreteur.renderAffreteursPage);
  router.post('/affreteurs', affreteur.createAffreteur);
  router.put('/affreteurs/:id', affreteur.updateAffreteurJson);
  router.post('/affreteurs/:id', affreteur.updateAffreteur);
  router.delete('/affreteurs/:id', affreteur.deleteAffreteur);

  return router;
};
