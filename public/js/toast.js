
(function () {
  const STORAGE_KEY = 'cabinet-bbs-toast';

  function getRoot() {
    let root = document.getElementById('toast-root');

    if (!root && document.body) {
      root = document.createElement('div');
      root.id = 'toast-root';
      root.className = 'toast-root';
      root.setAttribute('aria-live', 'polite');
      root.setAttribute('aria-atomic', 'true');
      document.body.appendChild(root);
    }

    return root;
  }

  function getMessageFromResponse(response, fallback) {
    const contentType = response.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      return response.json()
        .then((data) => {
          const message = data.error || data.message || fallback;
          const details = Array.isArray(data.details)
            ? data.details.map((item) => String(item || '').trim()).filter(Boolean)
            : [];

          if (details.length) {
            return [message, ...details.map((detail) => `- ${detail}`)].join('\n');
          }

          return message;
        })
        .catch(() => fallback);
    }

    return response.text()
      .then((text) => text.trim() || fallback)
      .catch(() => fallback);
  }

  function createToast(message, type, title) {
    const toast = document.createElement('div');
    toast.className = `app-toast app-toast--${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');

    const icon = document.createElement('span');
    icon.className = 'app-toast__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = type === 'error' ? '!' : 'OK';

    const content = document.createElement('div');
    content.className = 'app-toast__content';

    const titleEl = document.createElement('strong');
    titleEl.textContent = title || (type === 'error' ? 'Erreur' : 'Succès');

    const messageEl = document.createElement('span');
    messageEl.textContent = message;

    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'app-toast__close';
    closeButton.setAttribute('aria-label', 'Fermer la notification');
    closeButton.textContent = 'x';

    content.append(titleEl, messageEl);
    toast.append(icon, content, closeButton);

    closeButton.addEventListener('click', () => dismissToast(toast));

    return toast;
  }

  function dismissToast(toast) {
    toast.classList.add('app-toast--leaving');
    window.setTimeout(() => toast.remove(), 180);
  }

  function show(message, type = 'success', options = {}) {
    const root = getRoot();

    if (!root) {
      window.setTimeout(() => show(message, type, options), 0);
      return;
    }

    const toast = createToast(message, type, options.title);
    root.appendChild(toast);

    window.setTimeout(() => toast.classList.add('app-toast--visible'), 10);
    window.setTimeout(() => dismissToast(toast), options.duration || (type === 'error' ? 8200 : 4200));
  }

  function queue(message, type = 'success', options = {}) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
      message,
      type,
      title: options.title || '',
    }));
  }

  function flushQueuedToast() {
    const rawToast = window.localStorage.getItem(STORAGE_KEY);
    if (!rawToast) return;

    window.localStorage.removeItem(STORAGE_KEY);

    try {
      const toast = JSON.parse(rawToast);
      if (toast && toast.message) {
        show(toast.message, toast.type || 'success', { title: toast.title });
      }
    } catch (error) {
      console.error('Notification invalide:', error);
    }
  }

  async function submitForm(form, options = {}) {
    const submitButton = options.submitButton
      || document.querySelector(`[type="submit"][form="${form.id}"]`)
      || form.querySelector('[type="submit"]');
    const method = (form.getAttribute('method') || 'POST').toUpperCase();
    const successMessage = options.successMessage || 'Action réalisée avec succès.';
    const errorMessage = options.errorMessage || "L'action n'a pas pu être réalisée.";

    if (submitButton) {
      submitButton.disabled = true;
      submitButton.classList.add('is-loading');
    }

    try {
      const response = await window.fetch(form.action, {
        method,
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: new URLSearchParams(new FormData(form)),
      });

      if (!response.ok) {
        throw new Error(await getMessageFromResponse(response, errorMessage));
      }

      queue(successMessage, 'success');

      if (options.redirectUrl) {
        window.location.assign(options.redirectUrl);
      } else {
        window.location.reload();
      }
    } catch (error) {
      console.error(error);
      show(error.message || errorMessage, 'error');

      if (submitButton) {
        submitButton.disabled = false;
        submitButton.classList.remove('is-loading');
      }
    }
  }

  async function deleteAndReload(url, options = {}) {
    const successMessage = options.successMessage || 'Suppression réalisée avec succès.';
    const errorMessage = options.errorMessage || 'La suppression a échoué.';

    try {
      const response = await window.fetch(url, {
        method: 'DELETE',
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
      });

      if (!response.ok) {
        throw new Error(await getMessageFromResponse(response, errorMessage));
      }

      queue(successMessage, 'success');
      window.location.reload();
    } catch (error) {
      console.error(error);
      show(error.message || errorMessage, 'error');
    }
  }

  window.AppToast = {
    show,
    success(message, options) {
      show(message, 'success', options);
    },
    error(message, options) {
      show(message, 'error', options);
    },
    queue,
    queueSuccess(message, options) {
      queue(message, 'success', options);
    },
    queueError(message, options) {
      queue(message, 'error', options);
    },
    submitForm,
    deleteAndReload,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', flushQueuedToast);
  } else {
    flushQueuedToast();
  }
}());
