const express = require('express');
const { redirectIfAuthenticated, loginRateLimiter } = require('../../middleware/auth');

module.exports = function publicRoutes(controllers) {
  const router = express.Router();
  const { system, auth } = controllers;

  router.get('/', system.redirectRoot);
  router.get('/health', system.health);
  router.get('/login', redirectIfAuthenticated, auth.showLogin);
  router.post('/auth/login', loginRateLimiter, auth.submitLogin);
  router.get('/auth/logout', auth.logout);
  router.get('/auth/forgot-password', redirectIfAuthenticated, auth.forgotPasswordRedirect);
  router.post('/auth/forgot-password', redirectIfAuthenticated, auth.forgotPasswordRedirect);
  router.get('/auth/reset-password', redirectIfAuthenticated, auth.showResetPassword);
  router.post('/auth/reset-password', redirectIfAuthenticated, auth.submitResetPassword);

  return router;
};
