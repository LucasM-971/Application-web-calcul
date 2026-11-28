module.exports = function createAuthController(context) {
  const {
    createSession,
    destroySession,
    hasAdminPageAccess,
    authenticateUser,
    isPasswordResetTokenValid,
    resetPasswordWithToken,
    renderWithLayout,
    isDatabaseConnected,
    isValidResetPassword,
  } = context;

    async function showLogin(req, res) {
      const databaseConnected = await isDatabaseConnected();

      renderWithLayout(res, 'pages/login', {
        title: 'Cabinet BBS – Connexion',
        error: null,
        username: '',
        databaseConnected,
      });
    }

    async function submitLogin(req, res) {
      const username = req.body?.username || '';
      const password = req.body?.password || '';
      const user = await authenticateUser(username, password);

      if (!user) {
        const databaseConnected = await isDatabaseConnected();

        return renderWithLayout(res.status(401), 'pages/login', {
          title: 'Cabinet BBS – Connexion',
          error: 'Identifiant ou mot de passe incorrect.',
          username,
          databaseConnected,
        });
      }

      createSession(res, user, req);
      return res.redirect(hasAdminPageAccess(user) ? '/home' : '/list');
    }

    function logout(req, res) {
      destroySession(req, res);
      res.redirect('/login');
    }

    function forgotPasswordRedirect(req, res) {
      res.redirect(303, '/login?forgot=1');
    }

    async function showResetPassword(req, res) {
      const token = String(req.query?.token || '');

      try {
        const tokenValid = await isPasswordResetTokenValid(token);

        return renderWithLayout(res.status(tokenValid ? 200 : 400), 'pages/reset-password', {
          title: 'Nouveau mot de passe',
          error: tokenValid ? null : 'Ce lien de réinitialisation est invalide ou expiré.',
          token,
          tokenValid,
          resetComplete: false,
        });
      } catch (error) {
        console.error('Impossible de verifier le lien de reinitialisation:', error);
        return renderWithLayout(res.status(500), 'pages/reset-password', {
          title: 'Nouveau mot de passe',
          error: 'Impossible de vérifier ce lien pour le moment.',
          token: '',
          tokenValid: false,
          resetComplete: false,
        });
      }
    }

    async function submitResetPassword(req, res) {
      const token = String(req.body?.token || '');
      const password = String(req.body?.password || '');
      const passwordConfirmation = String(req.body?.passwordConfirmation || '');

      try {
        const tokenValid = await isPasswordResetTokenValid(token);

        if (!tokenValid) {
          return renderWithLayout(res.status(400), 'pages/reset-password', {
            title: 'Nouveau mot de passe',
            error: 'Ce lien de réinitialisation est invalide ou expiré.',
            token,
            tokenValid: false,
            resetComplete: false,
          });
        }

        if (!isValidResetPassword(password)) {
          return renderWithLayout(res.status(400), 'pages/reset-password', {
            title: 'Nouveau mot de passe',
            error: 'Votre nouveau mot de passe doit contenir au moins 8 caractères.',
            token,
            tokenValid: true,
            resetComplete: false,
          });
        }

        if (password !== passwordConfirmation) {
          return renderWithLayout(res.status(400), 'pages/reset-password', {
            title: 'Nouveau mot de passe',
            error: 'Les deux mots de passe ne correspondent pas.',
            token,
            tokenValid: true,
            resetComplete: false,
          });
        }

        const didResetPassword = await resetPasswordWithToken(token, password);

        if (!didResetPassword) {
          return renderWithLayout(res.status(400), 'pages/reset-password', {
            title: 'Nouveau mot de passe',
            error: 'Ce lien de réinitialisation est invalide ou expiré.',
            token,
            tokenValid: false,
            resetComplete: false,
          });
        }

        return renderWithLayout(res, 'pages/reset-password', {
          title: 'Nouveau mot de passe',
          error: null,
          token: '',
          tokenValid: false,
          resetComplete: true,
        });
      } catch (error) {
        console.error('Impossible de changer le mot de passe:', error);
        return renderWithLayout(res.status(500), 'pages/reset-password', {
          title: 'Nouveau mot de passe',
          error: "Impossible de changer le mot de passe pour le moment.",
          token,
          tokenValid: true,
          resetComplete: false,
        });
      }
    }

  return {
    showLogin,
    submitLogin,
    logout,
    forgotPasswordRedirect,
    showResetPassword,
    submitResetPassword,
  };
};
