import { formatPrice } from "./format-values.mjs";
const dictionary = await fetch("/data/product-table.json").then(response => response.json());
const title = document.getElementById("productTitle");
const price = document.getElementById("productPrice");
const status = document.getElementById("selectionStatus");
title.textContent = dictionary.items[0].displayName;
price.textContent = formatPrice(dictionary.items[0].unitPrice);
document.getElementById("switchProduct").addEventListener("click", () => {
  title.textContent = dictionary.items[1].displayName;
  price.textContent = formatPrice(dictionary.items[1].unitPrice);
  status.textContent = "Selection updated";
});
