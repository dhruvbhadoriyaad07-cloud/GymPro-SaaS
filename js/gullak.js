    /* PASTE-3-START  ·  JS: replace your whole "Glass Gullak Money Pot Animation Script" SCRIPT block with this.
       Your existing animateSquidGamePot() keeps working: it still calls window.setGullakFill(percent). */
    (function () {
      var NS = 'http://www.w3.org/2000/svg', pile = document.getElementById('gpPile');
      if (!pile) return;

      var ROWS = 25, PER = 7, N = ROWS * PER, seed = 11, level = 0, bills = [];
      function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
      var cols = ['#2FBF6A', '#25A85C', '#1D9150', '#3DD07B'];
      for (var r = 0; r < ROWS; r++) {
        var idx = [0, 1, 2, 3, 4, 5, 6].sort(function () { return rnd() - .5; });
        for (var i = 0; i < PER; i++) {
          var x = 24 + i * (252 / (PER - 1)) + (rnd() - .5) * 14, y = 338 - r * 10.8 + (rnd() - .5) * 3, a = (rnd() - .5) * 34, s = .82 + rnd() * .2;
          var g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'gp-b');
          var u = document.createElementNS(NS, 'use'); u.setAttribute('href', '#gpBill');
          u.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + a.toFixed(1) + ') scale(' + s.toFixed(2) + ') translate(-30 -14)');
          u.style.setProperty('--c', cols[Math.floor(rnd() * cols.length)]);
          g.appendChild(u); pile.appendChild(g); bills.push({ o: r * PER + idx[i], el: g });
        }
      }
      bills.sort(function (a, b) { return a.o - b.o; });

      // Select or dynamically ensure at least 4 falling note elements exist
      var fallerIds = ['gpFaller', 'gpFaller2', 'gpFaller3', 'gpFaller4'];
      var clipGroup = pile.parentNode;
      var fallers = [];
      fallerIds.forEach(function (id, i) {
        var el = document.getElementById(id);
        if (!el && clipGroup) {
          el = document.createElementNS(NS, 'g');
          el.setAttribute('id', id);
          el.style.opacity = '0';
          var u = document.createElementNS(NS, 'use');
          u.setAttribute('href', '#gpBill');
          u.setAttribute('transform', 'translate(-24 -11) scale(.8)');
          u.style.setProperty('--c', cols[i % cols.length]);
          el.appendChild(u);
          clipGroup.appendChild(el);
        }
        if (el) fallers.push(el);
      });

      // ── Endless Continuous Ultra Slow-Motion Floating Money Loop (Zero Pause) ──
      var DURATION = 5800; // Ultra slow-motion glide duration per note (5.8 seconds)
      var STAGGER = fallers.length > 0 ? (DURATION / fallers.length) : DURATION; // Staggered entry every ~1450ms
      var activeAnims = [];

      function startNoteLoop(el, idx) {
        if (!el || !el.animate) return;

        function cycle() {
          if (level >= N || document.hidden || still) {
            setTimeout(cycle, 400);
            return;
          }

          var safeLevel = Number.isFinite(level) ? level : 0;
          var landBase = 330 - Math.floor(safeLevel / PER) * 10.8;
          var landY = Math.max(145, landBase - (idx * 3.2) + (Math.random() - .5) * 6);

          // Slot width from 120 to 180, center is 150
          var slotSpread = [-14, 12, -6, 16][idx % 4] + (Math.random() - .5) * 6;
          var startX = 150 + slotSpread;
          var startRot = [-8, 7, -4, 9][idx % 4] + (Math.random() - .5) * 6;

          // Landing offsets across the pot bottom
          var landOffsets = [-46, 38, -20, 50];
          var landDx = landOffsets[idx % 4] + (Math.random() - .5) * 22;
          var landX = Math.min(236, Math.max(64, 150 + landDx));
          var landRot = (landDx * 0.7) + (Math.random() - .5) * 24;

          // Ultra slow-motion paper glide with 4 smooth swaying air curves
          var totalDrop = landY - 138;
          var midY1 = 138 + totalDrop * 0.22;
          var midX1 = startX + (landX - startX) * 0.18 + (idx % 2 === 0 ? 24 : -24);
          var midRot1 = startRot + (idx % 2 === 0 ? 26 : -26);

          var midY2 = 138 + totalDrop * 0.44;
          var midX2 = startX + (landX - startX) * 0.42 + (idx % 2 === 0 ? -20 : 20);
          var midRot2 = startRot + (idx % 2 === 0 ? -22 : 22);

          var midY3 = 138 + totalDrop * 0.68;
          var midX3 = startX + (landX - startX) * 0.68 + (idx % 2 === 0 ? 16 : -16);
          var midRot3 = landRot + (idx % 2 === 0 ? 18 : -18);

          var midY4 = 138 + totalDrop * 0.86;
          var midX4 = startX + (landX - startX) * 0.88 + (idx % 2 === 0 ? -10 : 10);
          var midRot4 = landRot + (idx % 2 === 0 ? -12 : 12);

          var scale = [0.82, 0.77, 0.84, 0.75][idx % 4];

          var kfs = [
            { transform: 'translate(' + startX.toFixed(1) + 'px, 122px) rotate(' + startRot.toFixed(1) + 'deg) scale(' + scale + ')', opacity: 0 },
            { transform: 'translate(' + startX.toFixed(1) + 'px, 138px) rotate(' + startRot.toFixed(1) + 'deg) scale(' + scale + ')', opacity: 1, offset: 0.06 },
            { transform: 'translate(' + midX1.toFixed(1) + 'px, ' + midY1.toFixed(1) + 'px) rotate(' + midRot1.toFixed(1) + 'deg) scale(' + scale + ')', opacity: 1, offset: 0.24 },
            { transform: 'translate(' + midX2.toFixed(1) + 'px, ' + midY2.toFixed(1) + 'px) rotate(' + midRot2.toFixed(1) + 'deg) scale(' + scale + ')', opacity: 1, offset: 0.46 },
            { transform: 'translate(' + midX3.toFixed(1) + 'px, ' + midY3.toFixed(1) + 'px) rotate(' + midRot3.toFixed(1) + 'deg) scale(' + scale + ')', opacity: 1, offset: 0.68 },
            { transform: 'translate(' + midX4.toFixed(1) + 'px, ' + midY4.toFixed(1) + 'px) rotate(' + midRot4.toFixed(1) + 'deg) scale(' + scale + ')', opacity: 1, offset: 0.86 },
            { transform: 'translate(' + landX.toFixed(1) + 'px, ' + landY.toFixed(1) + 'px) rotate(' + landRot.toFixed(1) + 'deg) scale(' + scale + ')', opacity: 1, offset: 0.96 },
            { transform: 'translate(' + landX.toFixed(1) + 'px, ' + landY.toFixed(1) + 'px) rotate(' + landRot.toFixed(1) + 'deg) scale(' + scale + ')', opacity: 0, offset: 1.0 }
          ];

          var anim = el.animate(kfs, {
            duration: DURATION,
            easing: 'cubic-bezier(.25, .8, .35, 1)'
          });

          // Continuous zero-pause loop: note restarts immediately on landing
          anim.onfinish = function () {
            cycle();
          };
        }

        setTimeout(cycle, idx * STAGGER);
      }
      // Launch the perpetual continuous loop for all 4 notes
      var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!still) {
        fallers.forEach(function (el, idx) {
          startNoteLoop(el, idx);
        });
      }

      // Resume immediately when browser tab becomes visible again
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden && !still) {
          fallers.forEach(function (el, idx) {
            if (!el.getAnimations || el.getAnimations().length === 0) {
              startNoteLoop(el, idx);
            }
          });
        }
      });

      window.dropGullakNotes = function () {
        // Fallback manual trigger if ever needed
      };

      // Same function name your existing code already calls: 0-100
      window.setGullakFill = function (p) {
        var rawPct = Number(p);
        p = Number.isFinite(rawPct) ? Math.max(0, Math.min(100, rawPct)) : 0;
        var t = N > 0 ? Math.round((p / 100) * N) : 0; if (p > 0 && t < 1) t = 1;
        var fresh = 0;
        bills.forEach(function (b) {
          var show = b.o < t, on = b.el.classList.contains('on');
          if (show && !on) { b.el.style.transitionDelay = Math.min(fresh++ * 26, 900) + 'ms'; b.el.classList.add('on'); }
          else if (!show && on) { b.el.style.transitionDelay = '0ms'; b.el.classList.remove('on'); }
        });
        level = t;
      }
    })();
