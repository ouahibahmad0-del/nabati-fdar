/**
 * نباتي فالدار — JavaScript ديال الواجهة
 * ------------------------------------------------
 * الموقع كيخدم بلا JavaScript: البحث، الفلترة، والصفحات كلها من السيرفر.
 * هاد الملف غير كيزيد تحسينات صغيرة:
 * 1. فتح وسد قائمة الهاتف.
 * 2. منع الإرسال المزدوج ديال فورم التواصل وفورم السكان.
 */
(function () {
  'use strict';

  // ===== 1. قائمة الهاتف =====
  const toggle = document.querySelector('.nav-toggle');
  const nav = document.getElementById('primary-nav');

  if (toggle && nav) {
    const toggleLabel = toggle.querySelector('.visually-hidden');
    const openLabel = toggle.getAttribute('data-open-label') || 'فتح القائمة';
    const closeLabel = toggle.getAttribute('data-close-label') || 'سد القائمة';

    const closeNav = function () {
      nav.classList.remove('is-open');
      toggle.setAttribute('aria-expanded', 'false');
      if (toggleLabel) toggleLabel.textContent = openLabel;
    };

    toggle.addEventListener('click', function () {
      const isOpen = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      if (toggleLabel) toggleLabel.textContent = isOpen ? closeLabel : openLabel;
    });

    // سد القائمة فاش كنختارو رابط
    nav.addEventListener('click', function (event) {
      if (event.target.closest('a')) closeNav();
    });

    // سد القائمة بـ Escape
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && nav.classList.contains('is-open')) {
        closeNav();
        toggle.focus();
      }
    });

    // سد القائمة إلا كليكا المستعمل برا
    document.addEventListener('click', function (event) {
      if (!nav.classList.contains('is-open')) return;
      if (nav.contains(event.target) || toggle.contains(event.target)) return;
      closeNav();
    });
  }

  // ===== 2. منع الإرسال المزدوج =====

  function lockOnSubmit(form) {
    if (!form) return;

    form.addEventListener('submit', function () {
      const button = form.querySelector('button[type="submit"]');
      if (!button) return;

      button.disabled = true;

      const label = button.getAttribute('data-sending-label');
      if (label) button.textContent = label;
    });
  }

  lockOnSubmit(document.querySelector('form[action="/contact"]'));
  lockOnSubmit(document.querySelector('form[action="/scan"]'));

  // ===== 3. معاينة اسم الصورة فالسكان =====
  const photoInput = document.getElementById('photo');

  if (photoInput) {
    const hint = photoInput.parentElement && photoInput.parentElement.querySelector('.field-hint');

    photoInput.addEventListener('change', function () {
      if (!hint) return;
      const file = photoInput.files && photoInput.files[0];
      if (!file) return;

      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      hint.textContent = `${file.name} · ${sizeMb} MB`;
    });
  }
})();
