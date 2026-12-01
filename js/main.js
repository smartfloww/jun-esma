const menuToggle = document.querySelector(".menu-toggle");
const navLinks = document.querySelector(".nav-links");

document.querySelectorAll(".year").forEach((year) => {
  year.textContent = String(new Date().getFullYear());
});

if (menuToggle && navLinks) {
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
  });

  navLinks.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeMenu));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menuToggle.getAttribute("aria-expanded") === "true") {
      closeMenu();
      menuToggle.focus();
    }
  });
}

const filterButtons = [...document.querySelectorAll(".filter-button")];
const galleryItems = [...document.querySelectorAll(".gallery-item")];

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    filterButtons.forEach((item) => {
      const selected = item === button;
      item.classList.toggle("active", selected);
      item.setAttribute("aria-pressed", String(selected));
    });

    const filter = button.dataset.filter;
    galleryItems.forEach((item) => {
      item.hidden = filter !== "all" && item.dataset.category !== filter;
    });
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

  const readVisibleItems = () => galleryItems.filter((item) => !item.hidden);
  const renderImage = (index) => {
    visibleItems = readVisibleItems();
    if (!visibleItems.length) return;

    currentIndex = (index + visibleItems.length) % visibleItems.length;
    const item = visibleItems[currentIndex];
    const image = item.querySelector("img");
    if (!(image instanceof HTMLImageElement)) return;
    lightboxImage.src = image.currentSrc || image.src;
    lightboxImage.alt = image.alt;
    caption.textContent = item.dataset.caption || image.alt;
    count.textContent = `${String(currentIndex + 1).padStart(2, "0")} / ${String(visibleItems.length).padStart(2, "0")}`;
  };

  galleryItems.forEach((item) => {
    item.addEventListener("click", () => {
      previouslyFocused = document.activeElement;
      visibleItems = readVisibleItems();
      currentIndex = visibleItems.indexOf(item);
      renderImage(currentIndex);
      lightbox.showModal();
      closeButton.focus();
    });
  });

  closeButton.addEventListener("click", () => lightbox.close());
  previousButton.addEventListener("click", () => renderImage(currentIndex - 1));
  nextButton.addEventListener("click", () => renderImage(currentIndex + 1));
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
}
