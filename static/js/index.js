// Everything on the page except the hero: math rendering (KaTeX auto-render), sizing the energy-terrain iframe, the
// figure animations, the model-size picker, the composition picker, the BibTeX copy button and the fade-ins.

var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
var hasIO = 'IntersectionObserver' in window;

// The terrain embed posts its height whenever its layout changes. Listen right away, since it can load before
// DOMContentLoaded. The posted value is documentElement.scrollHeight, which never drops below the frame's own
// height, so the frame could only grow. The embed is same-origin, so measure its body.
var terrain = document.getElementById('energy-terrain');
window.addEventListener('message', function(e) {
  if (!terrain || e.source !== terrain.contentWindow || !e.data) return;
  if (e.data.energyTerrainHeight) {
    var h = e.data.energyTerrainHeight;
    try { h = terrain.contentDocument.body.scrollHeight; } catch (err) { /* cross-origin: keep the posted value */ }
    terrain.style.height = h + 'px';
  }
});

// With reduced motion, stop the teaser animation and show its poster, which is the finished static figure.
var teaserVideo = document.getElementById('teaser-video');
if (teaserVideo && reduceMotion) {
  teaserVideo.removeAttribute('autoplay');
  teaserVideo.load();
}

// Figure animations further down start from the beginning when they first scroll into view, and pause off screen.
// Without this (no JS, reduced motion) they show their poster, the finished static figure.
if (!reduceMotion && hasIO) {
  var inView = new IntersectionObserver(function(entries) {
    entries.forEach(function(entry) {
      var v = entry.target;
      if (entry.isIntersecting) {
        if (!v.dataset.started) { v.dataset.started = '1'; v.currentTime = 0; }
        v.muted = true;
        var p = v.play();
        if (p && p.catch) p.catch(function() { /* autoplay blocked: the poster stays */ });
      } else {
        v.pause();
      }
    });
  }, { threshold: 0.5 });
  document.querySelectorAll('video.play-in-view').forEach(function(v) { inView.observe(v); });
}

// Blocks fade in once as they scroll into view (the CSS hides them only when this script has run and motion is on).
var blocks = document.querySelectorAll('.reveal');
if (reduceMotion || !hasIO) {
  blocks.forEach(function(b) { b.classList.add('in'); });
} else {
  var reveal = new IntersectionObserver(function(entries) {
    entries.forEach(function(entry) {
      if (entry.isIntersecting) { entry.target.classList.add('in'); reveal.unobserve(entry.target); }
    });
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
  blocks.forEach(function(b) { reveal.observe(b); });
}

// Model-size picker: shows one AM size and highlights its rows in the ImageNet and OOD tables.
var picker = document.getElementById('picker');
if (picker) {
  var sizeBtns = picker.querySelectorAll('.seg button');
  var out = { params: document.getElementById('pk-params'), fid: document.getElementById('pk-fid'), auroc: document.getElementById('pk-auroc') };
  sizeBtns.forEach(function(b) {
    b.addEventListener('click', function() {
      sizeBtns.forEach(function(o) { o.setAttribute('aria-pressed', String(o === b)); });
      Object.keys(out).forEach(function(k) {
        var el = out[k]; el.textContent = b.dataset[k];
        el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
      });
      document.querySelectorAll('tr.ours[data-size]').forEach(function(tr) { tr.classList.toggle('sel', tr.dataset.size === b.dataset.size); });
    });
  });
}

// Composition picker: object + scene = the sample from the summed energy. It steps through the pairs on its own while
// on screen until the reader picks one.
var composer = document.getElementById('composer');
if (composer) {
  var chips = Array.prototype.slice.call(composer.querySelectorAll('.chips button'));
  var imgs = { object: document.getElementById('cz-object'), scene: document.getElementById('cz-scene'), sum: document.getElementById('cz-sum') };
  var oName = document.getElementById('cz-o'), sName = document.getElementById('cz-s');
  var pick = function(b) {
    chips.forEach(function(o) { o.setAttribute('aria-pressed', String(o === b)); });
    var k = b.dataset.k, o = b.dataset.o, s = b.dataset.s;
    var alts = { object: 'Sample from the ' + o + ' energy', scene: 'Sample from the ' + s + ' energy',
                 sum: 'Sample from the summed energy: ' + o + ' with ' + s };
    Object.keys(imgs).forEach(function(r) {
      var im = imgs[r], src = './static/images/compose/' + k + '-' + r + '.jpg';
      if (reduceMotion || im.getAttribute('src') === src) { im.src = src; im.alt = alts[r]; return; }
      im.classList.add('swap');
      setTimeout(function() {
        im.onload = im.onerror = function() { im.classList.remove('swap'); };
        im.src = src; im.alt = alts[r];
      }, 200);
    });
    oName.textContent = o; sName.textContent = s;
  };
  var auto = !reduceMotion, onScreen = false;
  chips.forEach(function(b) { b.addEventListener('click', function() { auto = false; pick(b); }); });
  // warm the cache so the swaps are instant
  chips.forEach(function(b) { ['object', 'scene', 'sum'].forEach(function(r) { new Image().src = './static/images/compose/' + b.dataset.k + '-' + r + '.jpg'; }); });
  if (hasIO) new IntersectionObserver(function(e) { onScreen = e[0].isIntersecting; }, { threshold: 0.4 }).observe(composer);
  setInterval(function() {
    if (!auto || !onScreen || document.hidden) return;
    var i = chips.findIndex(function(b) { return b.getAttribute('aria-pressed') === 'true'; });
    pick(chips[(i + 1) % chips.length]);
  }, 3800);
}

document.addEventListener('DOMContentLoaded', function() {
  if (window.renderMathInElement) {
    renderMathInElement(document.body, {
      delimiters: [
        { left: '\\[', right: '\\]', display: true },
        { left: '\\(', right: '\\)', display: false },
      ],
      throwOnError: false,
    });
  }

  var copy = document.getElementById('copy-bib');
  copy.addEventListener('click', function() {
    navigator.clipboard.writeText(document.getElementById('bib').textContent).then(function() {
      copy.textContent = 'Copied';
      setTimeout(function() { copy.textContent = 'Copy'; }, 1500);
    });
  });
});
