/*
 * Langue du site de présentation : le français est écrit dans les pages, les autres langues viennent de
 * /site/i18n/<langue>.json (texte français de chaque bloc → traduction). Langue : choix du visiteur, partagé avec le jeu
 * (ar.lang), sinon celle du navigateur. Un texte sans traduction reste en français.
 * `arLang.keys()` (console) liste les textes de la page, pour compléter les fichiers.
 */
(function () {
  'use strict';
  var NAMES = { fr: 'Français', en: 'English', es: 'Español', de: 'Deutsch', it: 'Italiano', pt: 'Português', nl: 'Nederlands' };
  var LOCALES = { fr: 'fr-FR', en: 'en-GB', es: 'es-ES', de: 'de-DE', it: 'it-IT', pt: 'pt-PT', nl: 'nl-NL' };
  var ATTRS = ['aria-label', 'alt', 'placeholder', 'title'];
  var html = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem('ar.lang'); } catch (e) { /* stockage interdit */ }
  var nav = (navigator.language || 'en').slice(0, 2).toLowerCase();
  var lang = NAMES[saved] ? saved : NAMES[nav] ? nav : 'en';
  var dict = {};
  var letters = /[A-Za-zÀ-ÿ]/;

  var squeeze = function (s) { return s.replace(/\s+/g, ' ').trim(); };
  /** Blocs à traduire : éléments qui portent du texte ; leurs icônes (svg) deviennent {0}, {1}… */
  var units = function (root, out) {
    Array.prototype.forEach.call(root.children, function (el) {
      if (/^(svg|script|style)$/i.test(el.tagName) || el.classList.contains('lang-pick')) return;
      var own = Array.prototype.some.call(el.childNodes, function (n) { return n.nodeType === 3 && letters.test(n.data); });
      if (own) out.push(el);
      else units(el, out);
    });
    return out;
  };
  var read = function (el) {
    var svgs = [];
    var copy = el.cloneNode(true);
    Array.prototype.forEach.call(copy.querySelectorAll('svg'), function (s) { svgs.push(s.outerHTML); s.replaceWith('{' + (svgs.length - 1) + '}'); });
    return { key: squeeze(copy.innerHTML), svgs: svgs };
  };
  var withAttrs = function (fn, doc) {
    doc = doc || document;
    ATTRS.forEach(function (a) {
      Array.prototype.forEach.call(doc.querySelectorAll('[' + a + ']'), function (el) { if (letters.test(el.getAttribute(a)) && !el.closest('.lang-pick')) fn(el, a); });
    });
    var d = doc.querySelector('meta[name="description"]');
    if (d) fn(d, 'content');
  };
  var t = function (s) { return dict[s] || s; };
  var apply = function () {
    units(document.body, []).forEach(function (el) {
      var r = read(el);
      if (dict[r.key]) el.innerHTML = dict[r.key].replace(/\{(\d)\}/g, function (_, i) { return r.svgs[i] || ''; });
    });
    withAttrs(function (el, a) { el.setAttribute(a, t(el.getAttribute(a))); });
    document.title = t(document.title);
  };
  var picker = function () {
    var at = document.querySelector('[data-lang-pick]');
    if (!at) return;
    var s = document.createElement('select');
    s.className = 'lang-pick';
    s.setAttribute('aria-label', 'Langue / Language');
    Object.keys(NAMES).forEach(function (l) { s.add(new Option(NAMES[l], l, l === lang, l === lang)); });
    s.addEventListener('change', function () {
      try { localStorage.setItem('ar.lang', s.value); } catch (e) { /* stockage interdit */ }
      location.reload();
    });
    at.replaceWith(s);
  };

  html.lang = lang;
  if (lang !== 'fr') html.style.visibility = 'hidden';
  var load = lang === 'fr' ? Promise.resolve({}) : fetch('/site/i18n/' + lang + '.json').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
  var parsed = new Promise(function (ok) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ok); else ok(); });
  window.arLang = {
    lang: lang,
    locale: LOCALES[lang],
    t: t,
    keys: function (doc) {
      doc = doc || document;
      var k = units(doc.body, []).map(function (el) { return read(el).key; });
      withAttrs(function (el, a) { k.push(el.getAttribute(a)); }, doc);
      return k.concat(doc.title).filter(function (x, i, all) { return all.indexOf(x) === i; });
    },
    /** Page traduite : les scripts de la page attendent cette promesse. */
    ready: Promise.all([load, parsed]).then(function (r) {
      dict = r[0];
      picker();
      apply();
      html.style.visibility = '';
    })
  };
})();
