import test from "node:test";
import assert from "node:assert/strict";
import { escapar, html, crudo } from "../ui/escapar.js";

test("escapa los cinco caracteres que rompen el HTML", () => {
  assert.equal(
    escapar('CAÑO 3/4 <PVC> & "x" \'y\''),
    "CAÑO 3/4 &lt;PVC&gt; &amp; &quot;x&quot; &#39;y&#39;",
  );
});

test("un texto sin nada raro queda igual, con acentos y eñes", () => {
  assert.equal(escapar("Tornillo 1/4 ñandú"), "Tornillo 1/4 ñandú");
});

test("escapar acepta números y null sin romperse", () => {
  assert.equal(escapar(3500), "3500");
  assert.equal(escapar(null), "");
  assert.equal(escapar(undefined), "");
});

test("html escapa todo lo que se interpola", () => {
  const descripcion = "CAÑO 3/4 <PVC>";

  assert.equal(html`<li>${descripcion}</li>`, "<li>CAÑO 3/4 &lt;PVC&gt;</li>");
});

test("html no deja pasar una etiqueta que viene en un dato", () => {
  const malo = '<img src=x onerror="alert(1)">';

  assert.ok(!html`<p>${malo}</p>`.includes("<img"));
});

test("crudo deja pasar HTML ya armado con html", () => {
  const renglon = html`<li>${"<b>"}</li>`;

  assert.equal(html`<ul>${crudo(renglon)}</ul>`, "<ul><li>&lt;b&gt;</li></ul>");
});

test("html acepta una lista de renglones ya armados", () => {
  const items = ["a", "<b>"].map((x) => html`<li>${x}</li>`);

  assert.equal(html`<ul>${crudo(items.join(""))}</ul>`, "<ul><li>a</li><li>&lt;b&gt;</li></ul>");
});
