/* CL Growth Academy — site behaviour
   Mobile nav, scroll reveals, sticky-header state. No dependencies. */

(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- Mobile nav ---------------- */

  function initNav() {
    var toggle = document.querySelector('.nav-toggle');
    var links = document.querySelector('.nav-links');
    if (!toggle || !links) return;

    function isOpen() {
      return links.classList.contains('open');
    }

    function setOpen(open) {
      links.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    function close(returnFocus) {
      if (!isOpen()) return;
      setOpen(false);
      if (returnFocus) toggle.focus();
    }

    setOpen(false);

    toggle.addEventListener('click', function (e) {
      e.stopPropagation();
      setOpen(!isOpen());
    });

    /* ---- Dropdown ----
       A second dismissible layer inside the same nav, so it shares the
       Escape and outside-click handlers below rather than registering
       competing ones. Escape closes the dropdown FIRST and only falls
       through to the drawer when no dropdown is open — otherwise one key
       press would collapse both and lose the visitor's place. */

    var subTrigger = links.querySelector('.nav-sub-trigger');
    var subPanel = links.querySelector('.nav-panel');
    var hoverTimer = null;
    var desktop = window.matchMedia('(min-width: 801px)');

    function subIsOpen() {
      return !!subPanel && subPanel.classList.contains('open');
    }

    function setSubOpen(open) {
      if (!subPanel || !subTrigger) return;
      subPanel.classList.toggle('open', open);
      subTrigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    function closeSub(returnFocus) {
      if (!subIsOpen()) return;
      setSubOpen(false);
      if (returnFocus) subTrigger.focus();
    }

    if (subTrigger && subPanel) {
      setSubOpen(false);

      subTrigger.addEventListener('click', function (e) {
        e.stopPropagation();
        setSubOpen(!subIsOpen());
      });

      // Hover opens on desktop only. The close is delayed so a diagonal
      // path from trigger to panel does not dismiss it mid-travel; the
      // ::before bridge in the CSS covers the gap itself.
      var sub = subTrigger.parentElement;
      sub.addEventListener('mouseenter', function () {
        if (!desktop.matches) return;
        window.clearTimeout(hoverTimer);
        setSubOpen(true);
      });

      sub.addEventListener('mouseleave', function () {
        if (!desktop.matches) return;
        hoverTimer = window.setTimeout(function () { setSubOpen(false); }, 120);
      });

      // Tabbing out of the panel closes it
      sub.addEventListener('focusout', function (e) {
        if (!sub.contains(e.relatedTarget)) closeSub(false);
      });

      // Arrow keys walk the panel once it is open
      subPanel.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        var items = Array.prototype.slice.call(subPanel.querySelectorAll('a'));
        var i = items.indexOf(document.activeElement);
        var next = e.key === 'ArrowDown' ? i + 1 : i - 1;
        if (next < 0) next = items.length - 1;
        if (next >= items.length) next = 0;
        items[next].focus();
      });

      subTrigger.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowDown') return;
        e.preventDefault();
        setSubOpen(true);
        var first = subPanel.querySelector('a');
        if (first) first.focus();
      });
    }

    // Escape closes and returns focus to the trigger
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      // The consult dialog handles its own Escape natively, and the keydown
      // still bubbles here — without this, one press would dismiss the
      // dialog AND collapse the drawer behind it.
      if (document.querySelector('dialog[open]')) return;
      if (subIsOpen()) {
        closeSub(true);
        return;
      }
      close(true);
    });

    // Clicking outside the nav closes it
    document.addEventListener('click', function (e) {
      if (subIsOpen() && !links.contains(e.target)) closeSub(false);
      if (isOpen() && !links.contains(e.target) && e.target !== toggle) close(false);
    });

    // Following a link closes the drawer
    links.addEventListener('click', function (e) {
      if (e.target.closest('a')) {
        closeSub(false);
        close(false);
      }
    });

    // Leaving the mobile breakpoint resets state
    desktop.addEventListener('change', function (e) {
      if (e.matches) close(false);
      closeSub(false);
    });

    initNavIndicator(links, desktop);
  }

  /* ---------------- Sliding nav indicator ----------------

     Positioned from each item's live offsetLeft/offsetWidth rather than
     given a per-item pseudo-element, so the bar travels between items
     instead of cross-fading. Desktop only — inside the mobile drawer the
     items are stacked full width and the left-bar marker reads better. */

  function initNavIndicator(links, desktop) {
    var bar = links.querySelector('.nav-indicator');
    if (!bar) return;

    // The CTA is a filled button; underlining it would read as a mistake
    var items = Array.prototype.slice.call(
      links.querySelectorAll('a:not(.nav-cta), .nav-sub-trigger')
    );
    if (!items.length) return;

    /* [aria-current], not [aria-current="page"]: the dropdown trigger is a
       section marker carrying aria-current="true" (it is not itself a page),
       and it is what the bar should rest under on any channel page. DOM order
       puts it before the panel's own current link, which is hidden anyway. */
    var current = links.querySelector('[aria-current]:not(.nav-cta)');
    var resting = current || null;

    /* Measured with getBoundingClientRect against the list, not offsetLeft.
       offsetLeft is relative to the nearest positioned ancestor, and the
       dropdown trigger's is .nav-sub — so it reported 0 and parked the bar
       at the far left of the nav instead of under the trigger. */
    function moveTo(el) {
      if (!el || !desktop.matches) {
        bar.classList.remove('is-visible');
        return;
      }
      var base = links.getBoundingClientRect();
      var box = el.getBoundingClientRect();
      bar.style.transform = 'translateX(' + (box.left - base.left) + 'px)';
      bar.style.width = box.width + 'px';
      bar.classList.add('is-visible');
    }

    items.forEach(function (el) {
      el.addEventListener('mouseenter', function () { moveTo(el); });
      el.addEventListener('focus', function () { moveTo(el); });
    });

    links.addEventListener('mouseleave', function () { moveTo(resting); });
    links.addEventListener('focusout', function (e) {
      if (!links.contains(e.relatedTarget)) moveTo(resting);
    });

    // Re-measure on resize, rAF-throttled the same way initHeader does
    var ticking = false;
    window.addEventListener('resize', function () {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(function () {
        moveTo(resting);
        ticking = false;
      });
    }, { passive: true });

    moveTo(resting);
  }

  /* ---------------- Sticky header state ---------------- */

  function initHeader() {
    var header = document.querySelector('.site-header');
    if (!header) return;

    // The article pages' reading-progress bar rides this listener rather than
    // registering a second one. Queried once here, so the pages without a bar
    // pay one null check at boot and nothing per frame. Skipped entirely under
    // reduced motion, where §30 hides it anyway.
    var bar = reduceMotion ? null : document.querySelector('.article-progress span');
    var ticking = false;

    function update() {
      header.classList.toggle('is-scrolled', window.scrollY > 24);

      if (bar) {
        var max = document.documentElement.scrollHeight - window.innerHeight;
        var pct = max > 0 ? Math.min(1, window.scrollY / max) : 0;
        // scaleX rather than width, so this never triggers layout
        bar.style.transform = 'scaleX(' + pct + ')';
      }

      ticking = false;
    }

    window.addEventListener('scroll', function () {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    }, { passive: true });

    update();
  }

  /* ---------------- Scroll reveals ---------------- */

  function initReveals() {
    var targets = document.querySelectorAll('.reveal');
    if (!targets.length) return;

    // Reduced motion or no observer support: show everything immediately
    if (reduceMotion || !('IntersectionObserver' in window)) {
      for (var i = 0; i < targets.length; i++) {
        targets[i].classList.add('is-visible');
      }
      return;
    }

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.1 });

    targets.forEach(function (el) { observer.observe(el); });
  }

  /* ---------------- Client wall ----------------

     The logo wall used to feed a testimonial panel keyed off a CLIENTS map,
     with a click on a tile swapping in that provider's quote. Every quote
     was still unwritten, so the panel was pulled from the markup and the
     tiles went back to being plain divs. The map, the panel's wiring and
     its CSS are removed here rather than left dormant: they were 90 lines
     that nothing could reach, and a placeholder state for quotes that were
     never coming reads as a promise. Reinstating it means real quotes
     first, then markup, then the code. Both live in git.

     Note the wall itself is deliberately its own function. It used to
     share one guarded by `if (!track || !panel) return`, which meant
     removing the panel also silently killed the marquee's cloning, and
     with it the seamless loop. */

  function initLogoWall() {
    var track = document.getElementById('logo-track');
    if (!track) return;

    // Duplicate the set so translateX(-50%) loops seamlessly. Skipped
    // under reduced motion, which leaves the static wrapping wall.
    if (!reduceMotion) {
      var originals = Array.prototype.slice.call(track.children);
      originals.forEach(function (node) {
        var copy = node.cloneNode(true);
        // Decorative duplicate: keep it out of the a11y tree and the
        // tab order so logos aren't announced or tabbed to twice
        copy.setAttribute('aria-hidden', 'true');
        copy.setAttribute('tabindex', '-1');
        track.appendChild(copy);
      });
      track.classList.add('is-animating');
    }
  }

  /* ---------------- Curved gallery ----------------

     One row of photographs on a shallow concave curve. A card is FLAT and
     only ever turned, never bent, which is what lets a single radius round
     all four of its corners and keeps every photograph legible edge to
     edge — there is no vanishing point here and nothing shrinks away.

     Each card is placed from one number: how far its centre sits from the
     middle of the band, as a share of half the band's width. Rotation runs
     linearly with that, depth with its square, so the row reads as a
     shallow arc that brings its ends toward the reader.

     The row is cyclic rather than duplicated. Twenty cards sit at
     multiples of one pitch along a strip exactly twenty pitches long, and
     their position is taken modulo that length, so the card leaving at one
     edge IS the card arriving at the other and the loop cannot show a
     seam. Nothing is ever re-ordered or re-pointed at a new photograph.

     Everything that moves the row moves the same `offset`: the clock, a
     drag, nothing at all under reduced motion. */

  function initGallery() {
    var band = document.querySelector('.gallery');
    if (!band) return;
    var track = band.querySelector('.gallery-track');
    var cards = track ? [].slice.call(track.querySelectorAll('.gallery-card')) : [];
    if (!cards.length) return;

    var offset = 0;          // px the row has travelled
    var hovered = false;
    var dragging = false;
    var dragFrom = 0;        // pointer x when the drag began
    var dragBase = 0;        // offset when the drag began
    var last = 0;            // previous frame's timestamp
    var painted = null;      // offset the DOM currently shows
    var metrics = null;
    var running = false;

    function read() {
      var cs = getComputedStyle(band);
      var num = function (name, fallback) {
        var v = parseFloat(cs.getPropertyValue(name));
        return isNaN(v) ? fallback : v;
      };
      var cardW = num('--card-w', 300);
      var pitch = cardW + num('--gap', 14);
      return {
        cardW: cardW,
        pitch: pitch,
        total: pitch * cards.length,
        turn: num('--turn', 34),
        depth: num('--depth', 90),
        speed: num('--speed', 26),
        width: band.clientWidth
      };
    }

    function place(force) {
      var m = metrics;
      if (!m || !m.width) return;
      if (!force && painted === offset) return;
      painted = offset;

      var half = m.width / 2;
      for (var i = 0; i < cards.length; i++) {
        // + pitch before the modulo so a card on its way out keeps a real
        // negative position instead of wrapping to the far end mid-exit
        var x = (((i * m.pitch + offset + m.pitch) % m.total) + m.total) % m.total - m.pitch;
        var card = cards[i];
        if (x > m.width) {
          if (card.style.display !== 'none') card.style.display = 'none';
          continue;
        }
        if (card.style.display === 'none') card.style.display = '';

        var t = (x + m.cardW / 2 - half) / half;
        // Clamped so a card just outside the band does not keep turning
        // past the angle its neighbour at the edge is already at.
        if (t > 1.25) t = 1.25;
        else if (t < -1.25) t = -1.25;

        card.style.transform =
          'translate3d(' + x.toFixed(2) + 'px, -50%, ' +
          (m.depth * t * t).toFixed(2) + 'px) rotateY(' +
          (-m.turn * t).toFixed(3) + 'deg)';
      }
    }

    function frame(now) {
      if (!running) return;
      var dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      // Reduced motion stops the clock, not the row: a drag still works,
      // and what is on screen stays exactly where the reader left it.
      if (!hovered && !dragging && !reduceMotion && metrics) {
        offset -= metrics.speed * dt;
        if (offset <= -metrics.total) offset += metrics.total;
      }
      place(false);
      requestAnimationFrame(frame);
    }

    function start() {
      if (running) return;
      running = true;
      last = 0;
      requestAnimationFrame(frame);
    }

    function stop() { running = false; }

    function measure() {
      metrics = read();
      painted = null;        // geometry moved, so repaint whatever the offset
      place(true);
      band.classList.add('is-live');
    }

    // Mouse only. A touch "hover" fires on tap and would leave the row
    // stopped for good on a phone.
    band.addEventListener('pointerenter', function (e) {
      if (e.pointerType === 'mouse') hovered = true;
    });
    band.addEventListener('pointerleave', function (e) {
      if (e.pointerType === 'mouse') hovered = false;
    });

    band.addEventListener('pointerdown', function (e) {
      if (e.button !== undefined && e.button !== 0) return;
      /* An <img> is draggable by default, so without this the browser
         starts its own native image drag the moment the pointer moves,
         swallows every pointermove, and the row sits there while the
         cursor carries a ghost of the photograph around. */
      e.preventDefault();
      dragging = true;
      dragFrom = e.clientX;
      dragBase = offset;
      band.classList.add('is-dragging');
      if (band.setPointerCapture) band.setPointerCapture(e.pointerId);
    });

    band.addEventListener('pointermove', function (e) {
      if (!dragging || !metrics) return;
      offset = dragBase + (e.clientX - dragFrom);
      // Kept inside one strip length so the number cannot drift away over
      // a long session of dragging.
      offset = ((offset % metrics.total) + metrics.total) % metrics.total - metrics.total;
      place(false);
    });

    function endDrag(e) {
      if (!dragging) return;
      dragging = false;
      band.classList.remove('is-dragging');
      if (band.releasePointerCapture && e && e.pointerId !== undefined) {
        try { band.releasePointerCapture(e.pointerId); } catch (err) {}
      }
    }
    band.addEventListener('pointerup', endDrag);
    band.addEventListener('pointercancel', endDrag);

    if ('ResizeObserver' in window) {
      new ResizeObserver(measure).observe(band);
    } else {
      window.addEventListener('resize', measure);
    }

    /* The band sits well below the fold, and a loop painting twenty
       transforms a frame is not worth running at a section nobody has
       reached. It is measured once up front so the row is already in place
       when it does come into view. */
    measure();
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) start();
        else stop();
      }, { rootMargin: '200px 0px' }).observe(band);
    } else {
      start();
    }
  }

  /* ---------------- Hero video ----------------

     Decorative background motion. Under reduced motion, never start it —
     a video that has not played shows its poster, which is exactly the
     still fallback we want. CSS can't pause a video, and display:none
     would take the poster with it, so this has to be done here.

     `autoplay` stays in the markup so the video still works with JS
     off; this only takes it away from people who asked for less motion. */

  function initHeroVideo() {
    if (!reduceMotion) return;
    var video = document.querySelector('.hero-video');
    if (!video) return;
    video.removeAttribute('autoplay');
    video.pause();
  }

  /* ---------------- Homepage hero video ----------------

     Layered OVER the photo hero, never instead of it: the <picture> below
     stays the base layer, the poster and the fallback, so if this is
     skipped or fails to load there is no visible gap.

     Built here rather than in the markup on purpose. A <video> in the HTML
     is fetched even when CSS hides it, and preload is only a hint, so the
     only way to guarantee a phone downloads nothing is to not create the
     element. That also leaves no-JS visitors on the photo, which is the
     right fallback rather than a broken one.

     The source is 1600x598, authored for the newsletter's short wide band.
     In a full-viewport portrait window only about 17% of its width would be
     visible, upscaled 2.8x, for 2.89MB — twenty times the photo it would be
     covering. So: wide viewports only. */

  var HERO_VIDEO_SRC = 'video/newsletter-hero.mp4';

  function heroVideoWanted() {
    if (reduceMotion) return false;
    if (!window.matchMedia('(min-width: 701px)').matches) return false;

    // Respect an explicit data-saving preference where the browser exposes
    // one. Absent support is treated as "no objection", not as a blocker.
    var c = navigator.connection;
    if (c) {
      if (c.saveData) return false;
      if (c.effectiveType === '2g' || c.effectiveType === 'slow-2g') return false;
    }
    return true;
  }

  function initPhotoHeroVideo() {
    var frame = document.querySelector('body.photo-hero .photo-frame');
    if (!frame || frame.querySelector('video')) return;
    if (!heroVideoWanted()) return;

    var v = document.createElement('video');
    // muted and playsinline are both load-bearing: without either, mobile
    // browsers refuse to autoplay. Decorative, so it stays out of the
    // accessibility tree and, having no controls, out of the tab order.
    v.muted = true;
    v.loop = true;
    v.autoplay = true;
    v.playsInline = true;
    v.preload = 'metadata';
    v.setAttribute('aria-hidden', 'true');
    v.setAttribute('tabindex', '-1');
    v.src = HERO_VIDEO_SRC;

    // Only reveal once there are frames to show, or the fade would cross
    // from the photo to a black box.
    v.addEventListener('canplay', function () {
      v.classList.add('is-ready');
    });

    // If it cannot play, leave the photo showing and take the element back
    // out rather than stacking an empty layer over the hero.
    v.addEventListener('error', function () {
      if (v.parentNode) v.parentNode.removeChild(v);
    });

    // Insert before the content div so it sits above the picture and below
    // the scrim, keeping every contrast measurement valid.
    var content = frame.querySelector('.photo-hero-content');
    frame.insertBefore(v, content || null);

    var playing = v.play();
    if (playing && typeof playing.catch === 'function') {
      // Autoplay refusal is not an error worth surfacing; the poster photo
      // is already the intended still state.
      playing.catch(function () {});
    }
  }

  /* ---------------- Waitlist and enquiry forms ----------------

     Two kinds of form share the .js-waitlist class, and they are sent
     differently.

     NEWSLETTER (Beehiiv): subscribe(), posting to our own /api/subscribe.
     That function holds the Beehiiv key server side — it is never in a
     page or in this file — and answers {ok:true} only once Beehiiv has
     confirmed the subscription. So these sends are CONFIRMED too, and the
     success state only shows on ok:true; anything else shows the failure
     line and hands the form back.

     Two earlier versions got this wrong and are worth remembering. The
     first posted straight to Beehiiv with mode:'no-cors', which makes the
     response unreadable by design, and showed "You're in" whatever came
     back — including the months when the endpoint had stopped accepting
     the post at all. The second stopped lying by sending visitors to
     Beehiiv's own page in a new tab, correct but a dead end. The rule both
     were measured against is the one above: never report an outcome this
     code cannot see.

     ENQUIRY (Web3Forms): the consult dialog and contact.html. Web3Forms
     answers CORS and returns JSON, so these sends are CONFIRMED, not
     assumed: the success state only shows once Web3Forms says
     {success: true}, and a failure shows an error with Chris's direct
     email and phone instead. Submissions are emailed to the recipient set
     in the Web3Forms dashboard (chris@thegrowthacademy.com.au), not to an
     address written here.

     The access key is public by design. It only lets someone send TO
     that inbox, never read from it, which is why Web3Forms documents it
     for client-side use. The botcheck checkbox is Web3Forms' honeypot:
     hidden from people, so a submission with it ticked is a bot and
     Web3Forms drops it.

     The placeholder guard stays. A form whose action is still
     YOUR_FORM_ID is left entirely alone and reported to the console,
     because showing a success state for a submission that reached nobody
     is worse than letting the POST fail where the visitor can see it. */

  var W3F_ENDPOINT = 'https://api.web3forms.com/submit';
  var W3F_KEY = '20e51297-6939-43ef-94fe-527c33d09703';

  function lockForm(form) {
    // Nothing left to resubmit once the fields have faded out.
    // textarea and select are in this list because the enquiry forms have
    // one of each; without them the message and the "How did you find me?"
    // answer stay editable after the form completes.
    form.querySelectorAll('input, select, textarea, button').forEach(function (el) {
      el.disabled = true;
    });
  }

  /* ---- "How did you find me?" ----

     Two follow-up questions that only exist for their own answer. Hiding them
     is not enough on its own: a hidden `required` control still takes part in
     native constraint validation, and the browser then refuses to submit while
     showing nothing at all, because it cannot focus the control to hang the
     validation bubble off. Disabling it exempts it from validation AND drops
     it from FormData, so an irrelevant question never reaches the email
     either. The `required` attribute can therefore stay in the markup.

     Bound off the select rather than the page, because the two forms arrive
     differently: contact.html ships it in the markup, the consult dialog
     builds it at first open. */

  function initSourceField(form) {
    var select = form.querySelector('select[name="source"]');
    if (!select) return;
    var extras = form.querySelectorAll('.js-source-extra');

    function sync() {
      extras.forEach(function (wrap) {
        var show = wrap.dataset.source === select.value;
        wrap.hidden = !show;
        wrap.querySelectorAll('input').forEach(function (field) {
          field.disabled = !show;
          if (!show) field.value = '';
        });
      });
    }

    select.addEventListener('change', sync);
    sync(); // a back/forward restore hands the select back already answered
  }

  var THANK_YOU = '/thank-you';

  /* Reports a confirmed enquiry, then moves the visitor on.

     Only ever called from the success branch below, after Web3Forms has
     said the send went through, so a failed enquiry reports nothing and
     the visitor stays on the page with the error line.

     The GA4 event and the dataLayer push carry the same payload on
     purpose: gtag reaches the GA4 property directly, the push is what GTM
     can build its own tags off, and having them agree means the two never
     tell different stories about the same enquiry.

     The short wait before leaving is doing real work. gtag sends on a
     beacon that survives navigation, but a GTM tag listening for the
     dataLayer push has no such guarantee, and the success tick is worth
     showing before the page changes under the reader. */
  function reportLead(form) {
    var name = form.getAttribute('data-lead-name') || 'enquiry';
    var picked = form.querySelector('select[name="source"]');
    var source = picked && picked.value ? picked.value : 'not answered';

    if (typeof window.gtag === 'function') {
      window.gtag('event', 'generate_lead', { form_name: name, lead_source: source });
    }
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: 'generate_lead', form_name: name, lead_source: source });

    window.setTimeout(function () {
      window.location.assign(THANK_YOU);
    }, 700);
  }

  function sendEnquiry(form, pill) {
    var btn = form.querySelector('button[type="submit"]');
    var err = form.querySelector('.form-error');
    if (err) err.hidden = true;
    if (form.dataset.sending) return;
    form.dataset.sending = '1';

    var label = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Sending…';
    }

    var data = Object.fromEntries(new FormData(form));
    if (!data.access_key) data.access_key = W3F_KEY;
    // Which page the enquiry came from, so Chris can see what prompted it
    data.page = window.location.href;

    fetch(W3F_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(data)
    })
      .then(function (res) {
        return res.json().then(function (json) {
          if (!res.ok || !json.success) throw new Error(json.message || res.status);
        });
      })
      .then(function () {
        if (pill) pill.classList.add('is-submitted');
        lockForm(form);
        reportLead(form);
      })
      .catch(function (e) {
        console.warn('Enquiry did not send:', e);
        delete form.dataset.sending;
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = label;
        }
        if (err) err.hidden = false;
      });
  }

  /* Newsletter signup. Posts to our own /api/subscribe, which holds the
     beehiiv key server side and answers {ok:true} ONLY once beehiiv has
     confirmed the subscription.

     The success state is therefore earned, not assumed. The version this
     replaced posted straight to beehiiv with mode:'no-cors', which makes
     the response unreadable by design, and showed "You're in" whatever
     happened — including the months when the endpoint had stopped
     accepting the post at all. Nothing here may claim a signup on
     anything weaker than ok:true. */
  /* What a refused signup tells the visitor. /api/subscribe names the field
     it refused, and those two get a line that says what to fix. Everything
     else keeps the form's own failure line, with Chris's email in it. */
  var SIGNUP_ERRORS = {
    missing_first_name: 'Please add your first name.',
    invalid_email: 'Please check your email address.',
    rate_limited: 'Too many sign-ups from this connection in the last hour. Please try again later.'
  };

  /* ---- Spam protection for sign-ups ----

     Every form that posts to /api/subscribe sends two extra things, and the
     endpoint refuses a sign-up without them (see api/subscribe.js):

     - a Cloudflare Turnstile token, Managed mode. appearance
       'interaction-only' keeps the widget invisible unless Cloudflare wants
       a click, and only then does it take up room (.form-turnstile.is-visible);
     - a signed start time from GET /api/subscribe. The endpoint refuses a
       sign-up under three seconds old, so the page waits out whatever is
       left before sending. A person is never refused for being quick.

     Nothing loads until someone starts on a form (first focus or tap), so
     a page view never calls Cloudflare and the footer form on every page
     costs nothing until it is used.

     The real site key only runs on the production hostname. Everywhere
     else (Vercel previews, local runs) the page uses Cloudflare's
     always-pass TEST key, and the endpoint uses the matching test secret
     outside Production. A test token is refused in Production. */
  var TURNSTILE_HOSTS = ['thegrowthacademy.com.au', 'www.thegrowthacademy.com.au'];
  var TURNSTILE_SITE_KEY = TURNSTILE_HOSTS.indexOf(window.location.hostname) !== -1
    ? '0x4AAAAAAGfHg0es-I2sUfRi'
    : '1x00000000000000000000AA';
  var MIN_FORM_MS = 3000;
  // The endpoint refuses a start time over six hours old; fetch a new one first
  var START_MAX_AGE_MS = 5 * 60 * 60 * 1000;
  var turnstileLoad = null;

  function codeError(code) {
    var e = new Error(code);
    e.code = code;
    return e;
  }

  function loadTurnstile() {
    if (turnstileLoad) return turnstileLoad;
    turnstileLoad = new Promise(function (resolve, reject) {
      if (window.turnstile) { resolve(window.turnstile); return; }
      window.__clgaTurnstileReady = function () { resolve(window.turnstile); };
      var s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__clgaTurnstileReady';
      s.async = true;
      s.onerror = function () {
        turnstileLoad = null; // a later attempt may get through
        reject(new Error('Turnstile did not load'));
      };
      document.head.appendChild(s);
    });
    return turnstileLoad;
  }

  function fetchStart(g) {
    g.startPromise = fetch('/api/subscribe', { headers: { Accept: 'application/json' }, cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.started) {
          g.started = j.started;
          g.startedAt = Date.now();
        }
      })
      .catch(function () { /* readyToSend reports it */ });
    return g.startPromise;
  }

  function renderWidget(form, g) {
    loadTurnstile().then(function (ts) {
      if (g.widgetId != null) return;
      g.widgetId = ts.render(g.box, {
        sitekey: TURNSTILE_SITE_KEY,
        action: 'signup',
        appearance: 'interaction-only',
        // 'flexible' fills the form but cannot go under 300px; the narrowest
        // phones get the compact widget (150px wide, taller) instead
        size: form.clientWidth < 300 ? 'compact' : 'flexible',
        // Light on the cream panels, dark on the footer and dark sections
        theme: form.closest('.lead-panel, .section-paper') ? 'light' : 'dark',
        callback: function (token) { g.token = token; g.error = false; },
        'expired-callback': function () { g.token = ''; },
        'error-callback': function () { g.error = true; },
        'before-interactive-callback': function () { g.box.classList.add('is-visible'); },
        'after-interactive-callback': function () { g.box.classList.remove('is-visible'); }
      });
    }).catch(function () { g.error = true; });
  }

  // Started on first touch of the form, and safe to call again
  function guardFor(form) {
    if (form._guard) return form._guard;
    var g = form._guard = { started: '', startedAt: 0, token: '', widgetId: null, error: false, box: null };
    fetchStart(g);
    g.box = document.createElement('div');
    g.box.className = 'form-turnstile';
    var anchor = form.querySelector('.form-error');
    form.insertBefore(g.box, anchor && anchor.parentNode === form ? anchor : null);
    renderWidget(form, g);
    return g;
  }

  /* Resolves once there is a token, giving up after 20 seconds, or 8 once
     Turnstile has reported an error, unless the widget is asking the
     visitor to click, in which case it waits for them. */
  function waitForToken(form, g) {
    if (g.token) return Promise.resolve();
    // A blocked script gets another chance at the moment it matters
    if (g.error && g.widgetId == null) renderWidget(form, g);
    return new Promise(function (resolve, reject) {
      var waited = 0;
      var iv = window.setInterval(function () {
        waited += 250;
        if (g.token) { window.clearInterval(iv); resolve(); return; }
        var asking = g.box.classList.contains('is-visible');
        if ((!asking && (waited >= 20000 || (g.error && waited >= 8000))) || waited >= 180000) {
          window.clearInterval(iv);
          reject(codeError('verification_failed'));
        }
      }, 250);
    });
  }

  function readyToSend(form) {
    var g = guardFor(form);
    var fresh = g.started && Date.now() - g.startedAt < START_MAX_AGE_MS;
    return (fresh ? Promise.resolve() : g.startPromise.then(function () {
      return g.started && Date.now() - g.startedAt < START_MAX_AGE_MS ? null : fetchStart(g);
    }))
      .then(function () {
        if (!g.started) throw codeError('verification_unavailable');
        return waitForToken(form, g);
      })
      .then(function () {
        // A little over the endpoint's minimum, measured from when the start
        // time arrived, which is never earlier than when it was signed
        var left = MIN_FORM_MS + 300 - (Date.now() - g.startedAt);
        return new Promise(function (r) { window.setTimeout(r, Math.max(0, left)); });
      })
      .then(function () { return { started: g.started, turnstile: g.token }; });
  }

  // A token is single-use: after any send, get a new one for a retry.
  // A refused start time (expired, or signed before the secret changed) is
  // dropped too, so the retry asks for a new one instead of resending it.
  function spendToken(form, code) {
    var g = form._guard;
    if (!g) return;
    g.token = '';
    if (code === 'bad_request' || code === 'form_expired') g.started = '';
    if (window.turnstile && g.widgetId != null) {
      try { window.turnstile.reset(g.widgetId); } catch (e) { /* re-rendered on next send */ }
    }
  }

  function subscribe(form) {
    var btn = form.querySelector('button[type="submit"]');
    var err = form.querySelector('.form-error');
    var pill = form.querySelector('.form-pill');
    var field = form.querySelector('input[type="email"]');

    if (form.dataset.sending) return;
    form.dataset.sending = '1';
    if (err) {
      if (!err.dataset.generic) err.dataset.generic = err.innerHTML;
      err.innerHTML = err.dataset.generic;
      err.hidden = true;
    }

    var label = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Sending…';
    }

    function fail(code) {
      delete form.dataset.sending;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = label;
      }
      if (err) {
        if (SIGNUP_ERRORS[code]) err.textContent = SIGNUP_ERRORS[code];
        err.hidden = false;
      }
    }

    // Whatever brought them to this page travels with the signup, so a
    // campaign can be told apart from a visitor who simply found the site.
    var params = new URLSearchParams(window.location.search);
    var body = {
      email: field ? field.value : '',
      utm_source: params.get('utm_source') || '',
      utm_medium: params.get('utm_medium') || '',
      utm_campaign: params.get('utm_campaign') || '',
      referring_site: window.location.href
    };
    var honey = form.querySelector('input[name="botcheck"]');
    if (honey && honey.checked) body.botcheck = 'on';
    var first = form.querySelector('input[name="first_name"]');
    if (first && first.value) body.first_name = first.value;
    // The free-resource forms (the hub, the resource pages, newsletter.html)
    // carry a hidden `resource`. The footer and homepage forms do not.
    var resourceField = form.querySelector('input[name="resource"]');
    var resource = resourceField ? resourceField.value : '';
    if (resource) body.resource = resource;

    readyToSend(form)
      .then(function (guard) {
        body.started = guard.started;
        body.turnstile = guard.turnstile;
        return fetch(form.action, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(body)
        });
      })
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (json) {
          // Both have to agree. A 200 carrying ok:false is still a failure,
          // and so is a body that never arrived.
          if (!res.ok || !json || json.ok !== true) {
            var e = new Error('not confirmed');
            e.code = json && json.error;
            throw e;
          }
          return json;
        });
      })
      .then(function (json) {
        if (pill) pill.classList.add('is-submitted');
        lockForm(form);
        rememberSignedUp();
        if (resource) completeResourceSignup(resource, json.ref, body.first_name || '');
      })
      .catch(function (e) {
        console.warn('Subscription did not go through:', e);
        spendToken(form, e && e.code);
        fail(e && e.code);
      });
  }

  /* ---------------- Free resources ----------------

     A confirmed signup from a resource form goes to /resources/thanks.html.
     The subscriber reference rides in sessionStorage, never in the address:
     the thanks page uses it to attach the two follow-up answers to the
     right subscription, and the address bar, history, analytics and
     referrer headers never see it. sessionStorage rather than localStorage
     because it should not outlive the tab. Every storage call is guarded:
     private modes can throw, and the download links work without it. */

  var RESOURCE_THANKS = '/resources/thanks.html';
  var SIGNUP_REF_KEY = 'clga_signup_ref';
  // Carried beside the ref for the answers notification on the thanks page, in case
  // beehiiv's read-back leaves them out. sessionStorage only, never a URL.
  var SIGNUP_NAME_KEY = 'clga_signup_first_name';
  var SIGNUP_RESOURCE_KEY = 'clga_signup_resource';

  // GA4 runs through Google Tag Manager, so events go to the dataLayer and
  // GTM's tags pick them up. One push per event, so nothing counts twice.
  function pushEvent(name, params) {
    window.dataLayer = window.dataLayer || [];
    var payload = { event: name };
    for (var k in params) payload[k] = params[k];
    window.dataLayer.push(payload);
  }

  function storedSignup(key) {
    try { return window.sessionStorage.getItem(key) || ''; } catch (e) { return ''; }
  }

  function clearSignup() {
    try {
      [SIGNUP_REF_KEY, SIGNUP_NAME_KEY, SIGNUP_RESOURCE_KEY].forEach(function (k) {
        window.sessionStorage.removeItem(k);
      });
    } catch (e) { /* nothing to clear */ }
  }

  function completeResourceSignup(resource, ref, firstName) {
    try {
      if (ref) {
        window.sessionStorage.setItem(SIGNUP_REF_KEY, ref);
        window.sessionStorage.setItem(SIGNUP_NAME_KEY, String(firstName).trim().slice(0, 80));
        window.sessionStorage.setItem(SIGNUP_RESOURCE_KEY, resource);
      } else {
        clearSignup();
      }
    } catch (e) { /* the thanks page still shows every download */ }
    pushEvent('resource_signup', { resource: resource });
    // Long enough for the tick to land and for GTM to send the event.
    window.setTimeout(function () {
      window.location.assign(RESOURCE_THANKS);
    }, 700);
  }

  /* One event per file on every link to it: download_ plus the file name
     with no extension and hyphens as underscores, e.g.
     ndis-comment-block-keywords-block-only.csv fires
     download_ndis_comment_block_keywords_block_only. Delegated, so it
     covers every download link on every page, now and later. */
  function initDownloadEvents() {
    document.addEventListener('click', function (e) {
      // Matched on the resolved path, not the href text: the thanks page
      // links to "files/…", relative to /resources/.
      var link = e.target.closest ? e.target.closest('a[href]') : null;
      if (!link || link.pathname.indexOf('/resources/files/') !== 0) return;
      var file = link.pathname.split('/').pop();
      if (!file) return;
      pushEvent('download_' + file.replace(/\.[^.]+$/, '').replace(/-/g, '_'), { file_name: file });
    });
  }

  /* The thanks page's two questions. Shown only when this tab holds a
     subscriber reference from a signup, because there is nothing to attach
     the answers to otherwise. The download links never depend on it. */
  function initResourceQuestions() {
    var box = document.querySelector('.js-resource-questions');
    if (!box) return;
    var ref = '';
    try { ref = window.sessionStorage.getItem(SIGNUP_REF_KEY) || ''; } catch (e) { ref = ''; }
    if (!ref) return;
    box.hidden = false;

    var form = box.querySelector('form');
    var btn = form.querySelector('button[type="submit"]');
    var err = form.querySelector('.form-error');
    var done = box.querySelector('.js-resource-questions-done');
    var intro = box.querySelector('.js-resource-questions-intro');
    var skip = box.querySelector('.js-resource-skip');

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (form.dataset.sending) return;
      var role = form.querySelector('input[name="role"]:checked');
      var type = form.querySelector('input[name="business_type"]:checked');
      if (!role && !type) {
        if (err) err.hidden = false;
        return;
      }
      form.dataset.sending = '1';
      if (err) err.hidden = true;
      if (btn) btn.disabled = true;

      fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          ref: ref,
          first_name: storedSignup(SIGNUP_NAME_KEY),
          resource: storedSignup(SIGNUP_RESOURCE_KEY),
          role: role ? role.value : '',
          business_type: type ? type.value : ''
        })
      })
        .then(function (res) {
          return res.json().catch(function () { return null; }).then(function (json) {
            if (!res.ok || !json || json.ok !== true) throw new Error('not saved');
          });
        })
        .then(function () {
          lockForm(form);
          // The thank-you takes the form's place; nothing left to skip past
          form.hidden = true;
          if (intro) intro.hidden = true;
          if (skip) skip.hidden = true;
          if (done) done.hidden = false;
          // Answered once is enough for this tab
          clearSignup();
          showDownloads();
        })
        .catch(function (e2) {
          console.warn('Answers did not save:', e2);
          delete form.dataset.sending;
          if (btn) btn.disabled = false;
          if (err) err.hidden = false;
        });
    });
  }

  /* After the answers save: a moment to read the thank-you, then down to
     the downloads. Focus follows to the heading so a keyboard or screen
     reader user lands in the same place as everyone else; the thank-you is
     a status region, so it is announced before focus moves. */
  function showDownloads() {
    var downloads = document.getElementById('downloads');
    if (!downloads) return;
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.setTimeout(function () {
      downloads.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
      var heading = downloads.querySelector('h2');
      if (heading) {
        try { heading.focus({ preventScroll: true }); } catch (e) { heading.focus(); }
      }
    }, 900);
  }

  function bindWaitlistForm(form) {
    if (form.dataset.bound) return;
    form.dataset.bound = '1';

    // Before the YOUR_FORM_ID bail below: the conditional fields are plain UI
    // and should work even on a form that is not wired up to send.
    initSourceField(form);

    if (form.action.indexOf('YOUR_FORM_ID') !== -1) {
      console.warn(
        'Form not wired up: its action is still the Formspree ' +
        'placeholder, so submissions go nowhere. Left un-intercepted on ' +
        'purpose. A success message here would be a lie.', form
      );
      return;
    }

    if (form.action.indexOf('/api/subscribe') !== -1) {
      // The spam check starts when someone starts on the form
      var prime = function () { guardFor(form); };
      form.addEventListener('focusin', prime, { once: true });
      form.addEventListener('pointerdown', prime, { once: true });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        subscribe(form);
      });
      return;
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();

      // Native constraint validation has already passed by the time a
      // submit event fires, so there is nothing to re-check here
      sendEnquiry(form, form.querySelector('.form-pill'));
    });
  }

  function initWaitlistForms() {
    document.querySelectorAll('.js-waitlist').forEach(bindWaitlistForm);
  }

  /* ---------------- Consult dialog ----------------

     Built here rather than in the markup because it is identical on every
     page: eleven hand-maintained copies is exactly how the nav drifted.
     Injected once, on first open.

     Nothing in the HTML changes either. A delegated click intercepts
     anchors to contact.html that are .btn CTAs, so the buttons open the
     box while footer and prose links still navigate. The href stays a real
     fallback, and contact.html stays a real page. */

  var CONSULT_ACTION = W3F_ENDPOINT;

  function buildConsultDialog() {
    var dlg = document.createElement('dialog');
    dlg.className = 'consult';
    dlg.innerHTML =
      /* Outside .consult-grid on purpose. Inside .consult-form it scrolled
         with the form, and on a phone .consult-visual is ordered above the
         form, so the close button began its life off-screen — invisible at
         the exact moment someone wants it. Anchored to the dialog it stays
         pinned to the top-right corner at every width. */
      '<button class="consult-close" type="button" aria-label="Close">&times;</button>' +
      '<div class="consult-grid">' +
        '<div class="consult-form">' +
          '<span class="eyebrow">Free growth audit</span>' +
          '<h2>Straight to me.</h2>' +
          '<p class="consult-sub">Tell me what you are trying to grow. I will tell you straight whether I can help.</p>' +
          '<form class="js-waitlist" data-lead-name="growth_audit_popup" ' +
          'action="' + CONSULT_ACTION + '" method="POST">' +
            '<input type="hidden" name="access_key" value="' + W3F_KEY + '">' +
            '<input type="hidden" name="subject" value="New Free Growth Audit request">' +
            '<input type="hidden" name="from_name" value="The Growth Academy Website">' +
            '<input type="hidden" name="form" value="Free growth audit (popup)">' +
            '<input type="checkbox" name="botcheck" class="form-botcheck" tabindex="-1" autocomplete="off" aria-hidden="true">' +
            '<div class="form-row stack">' +
              '<div><label for="c-name">Name</label>' +
              '<input id="c-name" type="text" name="name" autocomplete="name" required></div>' +
              '<div><label for="c-email">Email</label>' +
              '<input id="c-email" type="email" name="email" autocomplete="email" required></div>' +
              '<div><label for="c-phone">Phone (optional)</label>' +
              '<input id="c-phone" type="tel" name="phone" autocomplete="tel"></div>' +
              '<div><label for="c-source">How did you find me?</label>' +
              '<div class="form-select"><select id="c-source" name="source" required>' +
                '<option value="" selected disabled>Please choose</option>' +
                '<option>Google search</option>' +
                '<option>LinkedIn</option>' +
                '<option>Instagram</option>' +
                '<option>Facebook</option>' +
                '<option>Referral (someone sent me)</option>' +
                '<option>Event or workshop</option>' +
                '<option>Podcast</option>' +
                '<option>Newsletter</option>' +
                '<option>Other</option>' +
              '</select></div></div>' +
              /* Same two follow-ups as contact.html, same names so both forms
                 produce the same email. initSourceField() is reached through
                 bindWaitlistForm() at the bottom of this function, which runs
                 after the dialog is in the document. */
              '<div class="js-source-extra" data-source="Referral (someone sent me)" hidden>' +
              '<label for="c-referred-by">Who sent you?</label>' +
              '<input id="c-referred-by" type="text" name="referred_by" autocomplete="off" required disabled></div>' +
              '<div class="js-source-extra" data-source="Other" hidden>' +
              '<label for="c-source-other">Where did you hear about me?</label>' +
              '<input id="c-source-other" type="text" name="source_other" autocomplete="off" required disabled></div>' +
              '<div><label for="c-msg">What is going on with your marketing?</label>' +
              '<textarea id="c-msg" name="message" rows="4" required></textarea></div>' +
              '<div>' +
                '<div class="form-pill form-pill-compact"><div class="form-pill-fields">' +
                '<button type="submit" class="btn btn-mustard">Send it &rarr;</button>' +
                '</div>' +
                /* Web3Forms confirms the send, so this only shows on a
                   real success. Kept to two words with the tick, same as
                   contact.html: the success line is absolutely positioned
                   inside the compact pill, and the longer sentence with
                   the email address overflowed it in a broken stack.

                   The address below is @thegrowthacademy.com.au, NOT
                   @clgrowthacademy.com.au. The latter has no MX records and
                   resolves to a link-local address, so mail to it bounces.
                   Do not switch domains until clgrowthacademy.com.au has
                   working mail. */
                '<p class="form-pill-success" role="status">' +
                '<svg class="form-tick" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
                '<circle cx="12" cy="12" r="10" opacity="0.35"/>' +
                '<path class="form-tick-path" d="M7.5 12.5l3 3 6-6.5"/>' +
                '</svg>' +
                'Message sent.</p></div>' +
                '<p class="form-error" role="alert" hidden>That did not send. ' +
                'Please reach me directly on ' +
                '<a href="mailto:chris@thegrowthacademy.com.au">chris@thegrowthacademy.com.au</a>' +
                ' or <a href="tel:+61431584725">+61 431 584 725</a>.</p>' +
                '<p class="form-note">We handle your details as set out in our ' +
                '<a href="/privacy.html">Privacy Policy</a>.</p>' +
              '</div>' +
            '</div>' +
          '</form>' +
        '</div>' +
        /* The fifteen years are SALES AND MARKETING, not sector tenure —
           this headline used to read "Fifteen years. / One sector." and the
           juxtaposition claimed fifteen years in NDIS and aged care, which
           is not true. Keep the two ideas attached to the right things.

           Each point below restates a claim already made elsewhere on the
           site (contact.html's "not an inbox someone else screens", the FAQ
           on lock-in contracts, this dialog's own subhead). Deliberately no
           response-time promise: the site states none, and inventing one
           would commit him to something he has not said. */
        '<div class="consult-visual">' +
          '<p class="consult-visual-copy">Fifteen years of sales<br>' +
          '<span class="script">and marketing.</span></p>' +
          '<ul class="consult-visual-points">' +
            '<li>I read this myself. Not an inbox someone else screens.</li>' +
            '<li>No lock-in contracts, ever.</li>' +
            '<li>If I can&rsquo;t help, I&rsquo;ll say so.</li>' +
          '</ul>' +
          '<p class="consult-visual-meta">NDIS &amp; aged care marketing</p>' +
        '</div>' +
      '</div>';
    document.body.appendChild(dlg);

    // Built after initWaitlistForms() has already run, so it has to be
    // bound here or its submit would fall through to a plain POST
    bindWaitlistForm(dlg.querySelector('form'));

    dlg.querySelector('.consult-close').addEventListener('click', function () {
      dlg.close();
    });

    // Clicking the backdrop closes. The dialog element itself is the full
    // viewport, so a click landing on it rather than on .consult-grid is
    // by definition outside the box.
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg) dlg.close();
    });

    return dlg;
  }

  /* ---------------- Newsletter nudge ----------------

     Slides in three seconds after load. Built here rather than in the markup
     for the same reason as the consult dialog: it is identical on every
     page, and eleven hand-maintained copies is how the nav drifted.

     Deliberately NOT a dialog and it never takes focus. It arrives
     unprompted, so moving the caret would interrupt someone mid-sentence
     in the consult form. Escape dismisses it only when focus is not
     inside something else that wants Escape.

     The link is root-relative, not the vercel.app URL: same destination,
     and it keeps working when the domain changes, so this never becomes
     part of the temporary-URL problem. */

  var NUDGE_KEY = 'cl-nudge-dismissed';
  var NUDGE_DELAY = 3000;

  /* sessionStorage, not localStorage, and deliberately so: dismissing it
     should hold for the current browsing session and no longer, so the
     newsletter gets offered again on a later visit. sessionStorage expires
     itself when the session ends, which is exactly that rule, with no
     timestamp arithmetic to get wrong.

     Worth knowing it is scoped per tab, so opening the site in a second tab
     counts as a second session and offers again. That is the trade for
     asking every session rather than once a month. */

  function nudgeDismissed() {
    // Storage throws in some privacy modes; a missing record just means show
    try {
      return !!window.sessionStorage.getItem(NUDGE_KEY);
    } catch (e) {
      return false;
    }
  }

  /* A confirmed sign-up, from any form on the site, in this browser. Unlike
     the dismissal above this is localStorage and never expires: someone
     already on the list should not be offered it again on a later visit. */
  var SIGNED_UP_KEY = 'clga_signed_up';

  function signedUp() {
    try {
      return !!window.localStorage.getItem(SIGNED_UP_KEY);
    } catch (e) {
      return false;
    }
  }

  function rememberSignedUp() {
    try {
      window.localStorage.setItem(SIGNED_UP_KEY, '1');
    } catch (e) { /* private mode: the nudge may show again, nothing worse */ }
    // Signed up from the footer while the nudge was showing: take it away
    var open = document.querySelector('.nudge');
    if (open && open.parentNode) open.parentNode.removeChild(open);
  }

  function rememberNudgeDismissed() {
    try {
      window.sessionStorage.setItem(NUDGE_KEY, '1');
    } catch (e) { /* nothing to do; it reappears next page view at worst */ }
  }

  function initNewsletterNudge() {
    // Pointless on the page it is advertising
    if (document.body.classList.contains('newsletter-page')) return;
    // Nor on the thanks page, where everyone has just signed up
    if (document.querySelector('.resource-thanks')) return;
    if (nudgeDismissed() || signedUp()) return;

    window.setTimeout(function () {
      if (document.querySelector('.nudge')) return;
      // A sign-up in the three seconds before it was due
      if (signedUp()) return;

      var el = document.createElement('aside');
      el.className = 'nudge';
      el.setAttribute('aria-label', 'Free weekly newsletter');
      el.innerHTML =
        '<button class="nudge-close" type="button" aria-label="Dismiss">&times;</button>' +
        '<p class="nudge-eyebrow">Free &middot; Weekly</p>' +
        '<p class="nudge-title">Free weekly newsletter</p>' +
        '<p class="nudge-body">Marketing, sales, and one thing to do each week. ' +
        'Written for NDIS and aged care providers.</p>' +
        '<a class="nudge-cta" href="/newsletter.html">Subscribe &rarr;</a>';

      document.body.appendChild(el);

      // Next frame, so the transition has a start state to move from
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(function () { el.classList.add('is-open'); });
      });

      function dismiss() {
        el.classList.remove('is-open');
        rememberNudgeDismissed();
        // Remove only once it has finished travelling, or it vanishes
        window.setTimeout(function () {
          if (el.parentNode) el.parentNode.removeChild(el);
        }, reduceMotion ? 0 : 500);
      }

      el.querySelector('.nudge-close').addEventListener('click', dismiss);

      document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        // The consult dialog and the nav own Escape while they are open
        if (document.querySelector('dialog[open]')) return;
        if (!el.parentNode) return;
        dismiss();
      });
    }, NUDGE_DELAY);
  }

  function initConsultDialog() {
    if (typeof HTMLDialogElement === 'undefined') return; // no dialog: links navigate
    var dlg = null;
    var opener = null;

    document.addEventListener('click', function (e) {
      var a = e.target.closest('a.btn');
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (!/(^|\/)contact\.html$/.test(href)) return;

      e.preventDefault();
      opener = a;
      if (!dlg) dlg = buildConsultDialog();
      dlg.showModal();

      /* Focus the first field on a pointer-and-keyboard machine, where it
         saves a click. NOT on a touch device: it raises the soft keyboard
         immediately, which eats half the viewport before the reader has
         seen what the box is, and scrolls the heading out of view.
         showModal() has already moved focus into the dialog, so the
         keyboard path is intact either way. */
      if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
        var first = dlg.querySelector('input');
        if (first) first.focus();
      }
    });

    // Focus back to whichever CTA opened it
    document.addEventListener('close', function (e) {
      if (dlg && e.target === dlg && opener) {
        opener.focus();
        opener = null;
      }
    }, true);
  }

  /* ---------------- Boot ---------------- */

  function init() {
    initNav();
    initHeader();
    initReveals();
    initLogoWall();
    initGallery();
    initHeroVideo();
    initPhotoHeroVideo();
    initWaitlistForms();
    initDownloadEvents();
    initResourceQuestions();
    initConsultDialog();
    initNewsletterNudge();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
