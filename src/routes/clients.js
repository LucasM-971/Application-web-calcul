const express = require('express');

module.exports = function clientRoutes(controllers) {
  const router = express.Router();
  const { client } = controllers;

  router.get('/clients', client.renderClientsPage);
  router.post(['/clients', '/api/clients'], client.createClient);
  router.put(['/clients/:id', '/api/clients/:id'], client.updateClientJson);
  router.post('/api/clients/:id', client.updateClient);
  router.delete(['/clients/:id', '/api/clients/:id'], client.deleteClient);

  return router;
};
