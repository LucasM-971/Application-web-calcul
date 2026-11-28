module.exports = function createSystemController(context) {
  const {
    renderWithLayout,
    sendMutationSuccess,
    handleMutationError,
    createValidationError,
    updateSessionUser,
    loadUserProfile,
    buildProfileFromBody,
    validateProfile,
    updateUserProfile,
  } = context;

    function redirectRoot(req, res) {
      res.redirect(req.user ? '/home' : '/login');
    }

    function health(req, res) {
      res.status(200).json({
        status: 'ok',
        uptime: process.uptime(),
      });
    }

    function renderHome(req, res) {
      renderWithLayout(res, 'pages/home', { title: 'Cabinet BBS' });
    }

    async function renderProfile(req, res) {
      let profile = req.user;

      try {
        profile = await loadUserProfile(req.user);
      } catch (error) {
        console.error('Impossible de charger le profil:', error);
      }

      renderWithLayout(res, 'pages/profile', {
        title: 'Mon profil',
        stylesheets: ['/css/profile.css'],
        profile,
      });
    }

    async function saveProfile(req, res) {
      try {
        const profile = buildProfileFromBody(req.body || {});
        const validationMessage = validateProfile(profile);
        if (validationMessage) {
          throw createValidationError(validationMessage);
        }

        const updatedProfile = await updateUserProfile(req.user, profile);
        updateSessionUser(req, res, updatedProfile);
        return sendMutationSuccess(req, res, '/profil');
      } catch (error) {
        if (error?.code === 'ER_DUP_ENTRY') {
          error = createValidationError('Ce login ou cet email est déjà utilisé par un autre compte.');
        }
        return handleMutationError(req, res, 'Impossible d\'enregistrer le profil', error);
      }
    }

  return {
    redirectRoot,
    health,
    renderHome,
    renderProfile,
    saveProfile,
  };
};
