'use strict';
module.exports=String.raw`
:root {
  --responsive-gap: clamp(
    12px,
    calc(2vw + max(
      4px,
      min(1vh, 12px)
    )),
    48px
  );
  --modern-border: 1px solid oklch(60% .2 30);
  --precise-width: 123.456789px;
}
.test-panel {
  width: var(--precise-width);
  padding: var(--responsive-gap);
  border: var(--modern-border);
  color: color-mix(in oklch, red 60%, blue);
}
.test-panel:after { content: "a  b"; }
@media (min-width: 800px) {
  .test-panel { padding: clamp(16px, calc(3vw - 2px), 56px); }
}
`;
