const express = require('express');

module.exports = function pageRoutes(controllers) {
  const router = express.Router();
  const { system } = controllers;

  router.get('/home', system.renderHome);
  router.get('/profil', system.renderProfile);
  router.post('/profil', system.saveProfile);

  return router;
};
