// Das Wenige, was im Browser passieren muss: Farbschema, Dialoge, Hinweise, Live-Anzeige.
// Alles andere erledigt htmx mit HTML vom Server.

(function () {
  'use strict';

  // --- Farbschema ---------------------------------------------------------------------

  const THEME_KEY = 'leadflow-theme';
  const systemDark = matchMedia('(prefers-color-scheme: dark)');

  function currentTheme() {
    return localStorage.getItem(THEME_KEY) || 'system';
  }

  function applyTheme() {
    const theme = currentTheme();
    const dark = theme === 'dark' || (theme === 'system' && systemDark.matches);
    document.documentElement.classList.toggle('dark', dark);
    document.querySelectorAll('[data-theme-choice]').forEach((button) => {
      button.setAttribute('aria-checked', String(button.dataset.themeChoice === theme));
    });
  }

  systemDark.addEventListener('change', applyTheme);

  // --- Dialoge (Navigation auf dem Handy, Lead-Details) -------------------------------

  const leadSheet = () => document.getElementById('lead-sheet');

  function closeDialog(dialog) {
    if (!dialog.open) return;
    dialog.close();
  }

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const opener = target.closest('[data-open-dialog]');
    if (opener) {
      document.getElementById(opener.dataset.openDialog)?.showModal();
      return;
    }

    if (target.closest('[data-close-dialog]')) {
      const dialog = target.closest('dialog');
      if (dialog) closeDialog(dialog);
      return;
    }

    // Klick auf den abgedunkelten Hintergrund schließt den Dialog.
    if (target instanceof HTMLDialogElement && target.open) {
      closeDialog(target);
      return;
    }

    const theme = target.closest('[data-theme-choice]');
    if (theme) {
      const value = theme.dataset.themeChoice;
      if (value === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, value);
      applyTheme();
      return;
    }

    const copy = target.closest('[data-copy]');
    if (copy) {
      navigator.clipboard?.writeText(copy.dataset.copy).then(() => {
        copy.querySelector('[data-copy-idle]').hidden = true;
        copy.querySelector('[data-copy-done]').hidden = false;
        setTimeout(() => {
          copy.querySelector('[data-copy-idle]').hidden = false;
          copy.querySelector('[data-copy-done]').hidden = true;
        }, 1500);
      });
      return;
    }

    const chartToggle = target.closest('[data-chart-toggle]');
    if (chartToggle) {
      const chart = chartToggle.closest('[data-chart]');
      const asTable = chartToggle.getAttribute('aria-pressed') !== 'true';
      chartToggle.setAttribute('aria-pressed', String(asTable));
      const label = asTable ? 'Als Diagramm anzeigen' : 'Als Tabelle anzeigen';
      chartToggle.setAttribute('aria-label', label);
      chartToggle.title = label;
      chart.querySelector('[data-chart-view="chart"]').hidden = asTable;
      chart.querySelector('[data-chart-view="table"]').hidden = !asTable;
      chart.querySelector('[data-chart-icon="table"]').hidden = asTable;
      chart.querySelector('[data-chart-icon="chart"]').hidden = !asTable;
    }
  });

  // Ein geschlossenes Detail-Panel soll nicht im Hintergrund weiter aktualisiert werden.
  document.addEventListener(
    'close',
    (event) => {
      if (event.target === leadSheet()) {
        document.getElementById('lead-sheet-body').replaceChildren();
      }
    },
    true,
  );

  // ⌘K / Strg+K springt in die Suche (von anderen Seiten aus zur Leads-Seite).
  function focusSearch() {
    const search = document.querySelector('[data-search]');
    if (search) search.focus();
    return Boolean(search);
  }

  document.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    if (!focusSearch()) window.location.assign('/leads#suche');
  });

  if (window.location.hash === '#suche') focusSearch();

  // --- Hinweise -----------------------------------------------------------------------

  function showToast({ tone = 'info', title, text }) {
    const template = document.getElementById('toast-template');
    const toast = template.content.firstElementChild.cloneNode(true);
    toast.querySelectorAll('[data-toast-icon]').forEach((icon) => {
      if (icon.dataset.toastIcon !== tone) icon.remove();
    });
    toast.querySelector('[data-toast-title]').textContent = title;
    const body = toast.querySelector('[data-toast-text]');
    if (text) body.textContent = text;
    else body.remove();
    toast.querySelector('[data-toast-close]').addEventListener('click', () => toast.remove());
    document.getElementById('toasts').append(toast);
    setTimeout(() => toast.remove(), 5000);
  }

  document.body.addEventListener('toast', (event) => showToast(event.detail));

  // --- Neue Leads hervorheben ---------------------------------------------------------

  let highlight = [];
  document.body.addEventListener('leads-changed', (event) => {
    highlight = (event.detail && event.detail.new) || [];
  });

  // --- Ereignisse von htmx ------------------------------------------------------------

  document.body.addEventListener('htmx:afterSwap', (event) => {
    // Detail-Inhalt geladen → Panel öffnen.
    if (event.detail.target.id === 'lead-sheet-body' && !leadSheet().open) {
      leadSheet().showModal();
    }
  });

  document.body.addEventListener('htmx:afterSettle', () => {
    for (const id of highlight) {
      document.querySelectorAll(`[data-lead-id="${id}"]`).forEach((row) => {
        row.classList.remove('animate-highlight');
        void row.offsetWidth;
        row.classList.add('animate-highlight');
      });
    }
    applyTheme();
  });

  // Navigation per hx-boost: offene Dialoge schließen.
  document.body.addEventListener('htmx:beforeRequest', (event) => {
    if (event.detail.boosted) {
      document.querySelectorAll('dialog[open]').forEach(closeDialog);
    }
  });

  // Live-Anzeige: grün, solange die Abfrage durchkommt; sonst „Getrennt“.
  function setLive(online) {
    document.querySelectorAll('[data-live-indicator]').forEach((indicator) => {
      indicator.querySelector('[data-live-label]').textContent = online ? 'Live' : 'Getrennt';
      const text = indicator.querySelector('[data-live-text]');
      if (text) text.textContent = online ? 'Neue Leads erscheinen automatisch' : 'Verbindung wird wiederhergestellt …';
      indicator.querySelector('[data-live-ping]').hidden = !online;
      const dot = indicator.querySelector('[data-live-dot]');
      dot.classList.toggle('bg-emerald-500', online);
      dot.classList.toggle('bg-faint', !online);
    });
  }

  const isLivePoll = (event) => event.detail.elt && event.detail.elt.id === 'live-poll';
  document.body.addEventListener('htmx:afterRequest', (event) => {
    if (isLivePoll(event)) setLive(event.detail.successful);
  });
  document.body.addEventListener('htmx:sendError', (event) => {
    if (isLivePoll(event)) setLive(false);
  });

  // Fehlerantworten (z. B. ein abgelaufener Lead-Link) nicht stillschweigend verschlucken.
  document.body.addEventListener('htmx:responseError', (event) => {
    if (isLivePoll(event)) return;
    showToast({
      tone: 'error',
      title: 'Aktion fehlgeschlagen',
      text: `Der Server antwortete mit Status ${event.detail.xhr.status}.`,
    });
  });

  applyTheme();
})();
