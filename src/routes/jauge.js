const express = require('express');

module.exports = function jaugeRoutes(controllers) {
  const router = express.Router();
  const { jauge } = controllers;

  router.get('/recueil-jauge', jauge.renderJaugePage);
  router.get('/recueil-jauge.xlsx', jauge.downloadJaugeXlsx);
  router.get('/recueil-jauge.xls', jauge.exportJaugeXls);

  return router;
};
