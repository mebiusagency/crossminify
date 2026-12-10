document.addEventListener("DOMContentLoaded", function () {
  const button = document.getElementById("detailToggle");
  const panel = document.getElementById(button.getAttribute("aria-controls"));
  button.addEventListener("click", function () {
    panel.hidden = !panel.hidden;
    button.setAttribute("aria-expanded", String(!panel.hidden));
  });
});
