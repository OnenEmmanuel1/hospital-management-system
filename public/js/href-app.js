/**
 * public/js/href-app.js
 * ReferTrack — Client-side application logic
 * Runs on all dashboard pages (deferred via <script defer>).
 */

'use strict';

// ══════════════════════════════════════════════════════════════════
//  NOTIFICATION PANEL
// ══════════════════════════════════════════════════════════════════
(function initNotifications() {
  const btn       = document.getElementById('href-notif-btn');
  const panel     = document.getElementById('href-notif-panel');
  const list      = document.getElementById('href-notif-list');
  const badge     = document.getElementById('href-notif-badge');
  const markAllBtn = document.getElementById('href-mark-all-read');

  if (!btn || !panel) return;

  let panelOpen = false;

  async function loadNotifications() {
    try {
      const res  = await fetch('/api/notifications');
      if (!res.ok) return;
      const data = await res.json();

      // Update badge
      if (data.unread_count > 0) {
        badge.textContent = data.unread_count;
        badge.classList.remove('href-hidden');
      } else {
        badge.classList.add('href-hidden');
      }

      if (!list) return;

      if (!data.notifications || data.notifications.length === 0) {
        list.innerHTML = '<div class="href-notif-loading">No notifications.</div>';
        return;
      }

      list.innerHTML = data.notifications.map(n => `
        <div class="href-notif-item ${n.is_read ? '' : 'unread'}" data-id="${n.id}" data-ref="${n.reference_id || ''}">
          <div class="href-notif-item-msg">${escHtml(n.message)}</div>
          <div class="href-notif-item-time">${formatRelTime(n.created_at)}</div>
        </div>
      `).join('');

      // Clicking a notification marks it read and navigates to reference
      list.querySelectorAll('.href-notif-item').forEach(item => {
        item.addEventListener('click', async () => {
          const id  = item.dataset.id;
          const ref = item.dataset.ref;
          if (id) await fetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
          if (ref) window.location.href = `/dashboard/references/${ref}`;
          else panel.style.display = 'none';
        });
      });
    } catch (e) {
      // silently fail — non-critical
    }
  }

  // Toggle panel on bell click
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    panelOpen = !panelOpen;
    panel.style.display = panelOpen ? 'block' : 'none';
    if (panelOpen) loadNotifications();
  });

  // Mark all read
  if (markAllBtn) {
    markAllBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await fetch('/api/notifications/read-all', { method: 'PATCH' });
      badge.classList.add('href-hidden');
      await loadNotifications();
    });
  }

  // Close on outside click
  document.addEventListener('click', (e) => {
    if (!btn.contains(e.target) && !panel.contains(e.target)) {
      panel.style.display = 'none';
      panelOpen = false;
    }
  });

  // Poll every 30 seconds for new notifications
  setInterval(async () => {
    try {
      const res  = await fetch('/api/notifications');
      if (!res.ok) return;
      const data = await res.json();
      if (data.unread_count > 0) {
        badge.textContent = data.unread_count;
        badge.classList.remove('href-hidden');
      } else {
        badge.classList.add('href-hidden');
      }
    } catch (e) {}
  }, 30000);
})();

// ══════════════════════════════════════════════════════════════════
//  SIDEBAR TOGGLE (mobile)
// ══════════════════════════════════════════════════════════════════
(function initSidebarToggle() {
  const toggle  = document.getElementById('href-sidebar-toggle');
  const sidebar = document.getElementById('href-sidebar');

  if (!toggle || !sidebar) return;

  toggle.addEventListener('click', () => {
    const isHidden = sidebar.style.display === 'none' || !sidebar.style.display;
    sidebar.style.display = isHidden ? 'flex' : 'none';
  });
})();

// ══════════════════════════════════════════════════════════════════
//  AUTO-DISMISS ALERTS
// ══════════════════════════════════════════════════════════════════
(function initAutoDismiss() {
  const alerts = document.querySelectorAll('.href-alert-dismissible');
  alerts.forEach(alert => {
    setTimeout(() => {
      alert.style.transition = 'opacity 0.4s ease';
      alert.style.opacity    = '0';
      setTimeout(() => alert.remove(), 400);
    }, 6000);
  });
})();

// ══════════════════════════════════════════════════════════════════
//  UTILITY FUNCTIONS
// ══════════════════════════════════════════════════════════════════
function escHtml(str) {
  const div = document.createElement('div');
  div.appendChild(document.createTextNode(str));
  return div.innerHTML;
}

function formatRelTime(dateStr) {
  const date = new Date(dateStr);
  const now  = Date.now();
  const diff = Math.floor((now - date.getTime()) / 1000);

  if (diff < 60)   return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return date.toLocaleDateString('en-GB');
}
