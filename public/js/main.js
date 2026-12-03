document.querySelectorAll(".year").forEach((year) => {
  year.textContent = String(new Date().getFullYear());
});

const menuToggle = document.querySelector(".menu-toggle");
const navLinks = document.querySelector(".nav-links");

if (menuToggle instanceof HTMLButtonElement && navLinks instanceof HTMLElement) {
  const closeMenu = () => {
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Open navigation");
    navLinks.classList.remove("is-open");
  };

  menuToggle.addEventListener("click", () => {
    const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!isOpen));
    menuToggle.setAttribute("aria-label", isOpen ? "Open navigation" : "Close navigation");
    navLinks.classList.toggle("is-open", !isOpen);
    if (!isOpen) {
      requestAnimationFrame(() => {
        if (navLinks.getBoundingClientRect().bottom > window.innerHeight) {
          navLinks.lastElementChild?.scrollIntoView({
            block: "nearest",
            behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
          });
        }
      });
    }
  });

  navLinks.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeMenu));
  document.addEventListener("click", (event) => {
    if (event.target instanceof Node && !navLinks.contains(event.target) && !menuToggle.contains(event.target)) {
      closeMenu();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menuToggle.getAttribute("aria-expanded") === "true") {
      closeMenu();
      menuToggle.focus();
    }
  });

  window.matchMedia("(min-width: 721px)").addEventListener("change", closeMenu);
}

  const header = document.querySelector(".site-header");
if (header instanceof HTMLElement) {
  let scrollPending = false;
  const updateHeader = () => {
    header.classList.toggle("is-compact", window.scrollY > 24);
    scrollPending = false;
  };

  window.addEventListener("scroll", () => {
    if (!scrollPending) {
      window.requestAnimationFrame(updateHeader);
      scrollPending = true;
    }
  }, { passive: true });
  updateHeader();
}

const mobileBooking = document.querySelector(".mobile-booking");
if (mobileBooking instanceof HTMLElement && "IntersectionObserver" in window) {
  const visibleStops = new Set();
  const bookingObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) visibleStops.add(entry.target);
      else visibleStops.delete(entry.target);
    });
    mobileBooking.classList.toggle("is-hidden", visibleStops.size > 0);
  }, { threshold: 0.05 });

  document.querySelectorAll(".mobile-cta-stop, .site-footer").forEach((section) => bookingObserver.observe(section));
}

const filterButtons = [...document.querySelectorAll(".filter-button")];
const galleryItems = [...document.querySelectorAll(".gallery-item")];
const galleryResultCount = document.querySelector(".gallery-result-count");

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    filterButtons.forEach((item) => {
      const selected = item === button;
      item.classList.toggle("active", selected);
      item.setAttribute("aria-pressed", String(selected));
    });

    const filter = button.dataset.filter;
    let visibleCount = 0;
    galleryItems.forEach((item) => {
      const categories = (item.dataset.categories || item.dataset.category || "").split(/\s+/);
      item.hidden = filter !== "all" && !categories.includes(filter);
      if (!item.hidden) visibleCount += 1;
    });

    if (galleryResultCount) {
      galleryResultCount.textContent = `Showing ${visibleCount} ${visibleCount === 1 ? "photo" : "photos"}`;
    }
  });
});

const lightbox = document.querySelector(".lightbox");
if (lightbox instanceof HTMLDialogElement) {
  const lightboxImage = lightbox.querySelector(".lightbox-image");
  const caption = lightbox.querySelector(".lightbox-caption");
  const count = lightbox.querySelector(".lightbox-count");
  const closeButton = lightbox.querySelector(".lightbox-close");
  const previousButton = lightbox.querySelector(".lightbox-prev");
  const nextButton = lightbox.querySelector(".lightbox-next");
  let visibleItems = [];
  let currentIndex = 0;
  let previouslyFocused = null;
  let touchStart = null;

  const readVisibleItems = () => galleryItems.filter((item) => !item.hidden);
  const renderImage = (index) => {
    visibleItems = readVisibleItems();
    if (!visibleItems.length || !(lightboxImage instanceof HTMLImageElement)) return;

    currentIndex = (index + visibleItems.length) % visibleItems.length;
    const item = visibleItems[currentIndex];
    const image = item.querySelector("img");
    if (!(image instanceof HTMLImageElement)) return;

    lightboxImage.src = image.currentSrc || image.src;
    lightboxImage.alt = image.alt;
    if (caption) caption.textContent = item.dataset.caption || image.alt;
    if (count) count.textContent = `${currentIndex + 1} of ${visibleItems.length}`;
  };

  galleryItems.forEach((item) => {
    item.addEventListener("click", () => {
      previouslyFocused = document.activeElement;
      visibleItems = readVisibleItems();
      currentIndex = visibleItems.indexOf(item);
      renderImage(currentIndex);
      lightbox.showModal();
      if (closeButton instanceof HTMLElement) closeButton.focus();
    });
  });

  closeButton?.addEventListener("click", () => lightbox.close());
  previousButton?.addEventListener("click", () => renderImage(currentIndex - 1));
  nextButton?.addEventListener("click", () => renderImage(currentIndex + 1));
  lightbox.addEventListener("click", (event) => {
    if (event.target === lightbox) lightbox.close();
  });
  lightbox.addEventListener("close", () => {
    if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
  });
  lightbox.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") renderImage(currentIndex - 1);
    if (event.key === "ArrowRight") renderImage(currentIndex + 1);
  });
  lightbox.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") touchStart = { x: event.clientX, y: event.clientY };
  });
  lightbox.addEventListener("pointerup", (event) => {
    if (event.pointerType !== "touch" || !touchStart) return;
    const deltaX = event.clientX - touchStart.x;
    const deltaY = event.clientY - touchStart.y;
    if (Math.abs(deltaX) > 48 && Math.abs(deltaX) > Math.abs(deltaY) * 1.25) {
      renderImage(currentIndex + (deltaX < 0 ? 1 : -1));
    }
    touchStart = null;
  });
  lightbox.addEventListener("pointercancel", () => {
    touchStart = null;
  });
}
