/* Bitline block rail: a live ruler under every page title. Recent blocks are ticks placed by real time, an orange bar grows from the
   last block to now, and the hatched zone on the right is the near future. When a block lands the new tick pulses once. */
(function () {
  "use strict";
  var B = window.Bitline, C = B.chain, $ = B.$, F = B.fmt, esc = B.esc;
  var host = document.querySelector(".toolbar");
  if (!host) return;
  var PAST = 50 * 60, FUT = 10 * 60, SPAN = PAST + FUT; // seconds shown before and after "now"
  var rail = document.createElement("div");
  rail.className = "rail"; rail.id = "rail"; rail.setAttribute("role", "group"); rail.setAttribute("aria-label", "Block timing");
  rail.innerHTML =
    '<div class="rail-meta"><b id="railAge">Waiting for the first block</b><span id="railNote"></span></div>' +
    '<div class="rail-track" id="railTrack" aria-hidden="true"><i class="rail-fut"></i><i class="rail-sweep" id="railSweep"></i><i class="rail-exp" id="railExp"></i><i class="rail-now"></i></div>' +
    '<div class="rail-scale" aria-hidden="true"><span data-s="left:0">50 min ago</span><span data-s="left:33.333%">30</span><span data-s="left:66.667%">10</span><span class="rail-n" data-s="left:83.333%">now</span><span data-s="left:100%">+10</span></div>';
  host.parentNode.insertBefore(rail, host.nextSibling);
  var track = $("railTrack"), ticks = {}, lastSeen = 0, pulse = null;

  function pct(secsFromNow) { return ((PAST + secsFromNow) / SPAN * 100); } // secsFromNow is negative for the past
  function paint() {
    var blocks = (C.blocks || []).filter(function (b) { return b && b.timestamp; });
    if (!blocks.length) return;
    var now = Date.now() / 1000, tip = blocks[0], age = Math.max(0, now - tip.timestamp), seen = {};
    blocks.forEach(function (b) {
      var d = b.timestamp - now; // seconds, negative
      if (d < -PAST - 30) return;
      seen[b.height] = 1;
      var el = ticks[b.height];
      if (!el) {
        el = ticks[b.height] = document.createElement("i"); el.className = "rail-b";
        el.title = "Block " + F.int(b.height) + (b.extras && b.extras.pool ? ", " + b.extras.pool.name : "");
        track.appendChild(el);
        if (lastSeen && b.height > lastSeen && !matchMedia("(prefers-reduced-motion: reduce)").matches) { el.classList.add("land"); setTimeout(function () { el.classList.remove("land"); }, 1400); }
      }
      el.style.left = pct(d).toFixed(2) + "%";
    });
    Object.keys(ticks).forEach(function (h) { if (!seen[h]) { ticks[h].remove(); delete ticks[h]; } });
    lastSeen = Math.max(lastSeen, tip.height);
    var x0 = pct(tip.timestamp - now), x1 = pct(0);
    var sw = $("railSweep"); sw.style.left = Math.max(0, x0) + "%"; sw.style.width = Math.max(0, x1 - Math.max(0, x0)) + "%";
    var exp = $("railExp"), e = tip.timestamp + 600 - now;
    exp.style.display = e > 0 ? "" : "none"; exp.style.left = pct(e).toFixed(2) + "%";
    $("railAge").textContent = "Block " + F.int(tip.height) + " was found " + (age < 5 ? "just now" : F.dur(age) + " ago");
    $("railNote").textContent = age > 1200 ? "A long gap. Block times are random." : "Typical gap: 10 minutes";
  }
  B.on("chain", function (part) { if (part === "blocks") paint(); });
  B.on("newblock", paint);
  setInterval(paint, 1000);
  paint();

  function apply() { rail.hidden = B.load().rail === false; }
  B.setRail = function (on) { B.save({ rail: !!on }); apply(); B.emit("rail", !!on); };
  apply();
})();
