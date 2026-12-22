// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// How each mood looks. a and b are what the cloth lets through where it is dyed and where the pattern kept the dye out;
// pattern is its place in cloth.js; wind is how much the pattern itself drifts; dark and light are the ground it colours.
// air is how the cloth takes the air (air.js): give (how easily it is moved), damp (how soon it is still again), breeze (its own
// slow air while it plays), lift (how much a swell of the music raises it), drops (small knocks), gusts (air passing by).
const LOOKS = {
  none:     { a: '#8d8371', b: '#cfc6b4', pattern: 13, wind: 0.3, dark: '#131210', light: '#e6e5df',
    air: { give: 1, damp: 2, breeze: 0.1, lift: 0.5 } },
  rain:     { a: '#4f7f9e', b: '#d3e6ea', pattern: 0, wind: 0.45, dark: '#0d1418', light: '#dbe3e5',
    air: { give: 0.75, damp: 2.9, breeze: 0.1, lift: 0.6, drops: 1 } },
  morning:  { a: '#e0683f', b: '#ffdcab', pattern: 1, wind: 0.6, dark: '#1b110c', light: '#f3e6d8',
    air: { give: 1.1, damp: 1.8, breeze: 0.6, lift: 1.3 } },
  night:    { a: '#1f3a74', b: '#cfdcf7', pattern: 2, wind: 0.3, dark: '#090d19', light: '#d9dde8',
    air: { give: 0.85, damp: 2.3, breeze: 0.05, lift: 0.5 } },
  ethereal: { a: '#b583b4', b: '#ffe3e0', pattern: 6, wind: 0.45, dark: '#171019', light: '#ede3ea',
    air: { give: 1.2, damp: 1.8, breeze: 0.6, lift: 1.3 } },
  veil:     { a: '#a3cbd3', b: '#fbfdf6', pattern: 7, wind: 1.0, dark: '#12191b', light: '#e9eff0',
    air: { give: 1.3, damp: 1.7, breeze: 0.9, lift: 1.5 } },
  alley:    { a: '#161d38', b: '#ff5b45', pattern: 8, wind: 0.25, dark: '#07080e', light: '#d2d5dc',
    air: { give: 1, damp: 2, breeze: 0.15, lift: 0.7, gusts: 1 } },
  cavern:   { a: '#4a352a', b: '#e0924c', pattern: 9, wind: 0.1, dark: '#0b0807', light: '#ddd6ce',
    air: { give: 0.7, damp: 2.6, breeze: 0.05, lift: 0.4 } },
  space:    { a: '#1a2248', b: '#ffffff', pattern: 12, wind: 0.08, dark: '#06070d', light: '#d8dae3',
    air: { give: 0.8, damp: 2.3, breeze: 0.08, lift: 0.5 } },
};
