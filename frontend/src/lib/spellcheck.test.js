import { describe, it, expect, afterEach } from 'vitest';
import { applySpellCheck, shouldSpellCheck, startSpellCheck } from './spellcheck';

const html = (s) => { const d = document.createElement('div'); d.innerHTML = s; document.body.appendChild(d); return d; };
const sc = (el) => el.getAttribute('spellcheck');
let stop;
afterEach(() => { stop?.(); stop = null; document.body.innerHTML = ''; });

describe('applySpellCheck: free-text fields get spell-check', () => {
  it('turns it on for text inputs, search boxes and textareas', () => {
    const d = html(`
      <input id="a" type="text" placeholder="Enter shop name">
      <input id="b" placeholder="Facility name">
      <input id="c" type="search">
      <textarea id="d"></textarea>
      <div id="e" contenteditable="true"></div>`);
    applySpellCheck(d);
    for (const id of ['a', 'b', 'c', 'd', 'e']) expect(sc(d.querySelector('#' + id)), id).toBe('true');
  });
});

describe('applySpellCheck: ordinary words are not mistaken for codes', () => {
  it('keeps spell-check ON for names and address lines that merely contain letters like "lat", "date", "pan", "pin"', () => {
    const d = html(`
      <input id="a1" type="text" placeholder="Flat/House No, Building Name">
      <input id="a2" type="text" placeholder="Candidate name">
      <input id="a3" type="text" placeholder="Company name">
      <input id="a4" type="text" placeholder="Shipping instructions">
      <input id="a5" type="text" placeholder="Update message">
      <input id="a6" type="text" placeholder="Spinning wheel">
      <input id="a7" type="text" placeholder="Landmark">
      <input id="a8" type="text" name="shopName">
      <input id="a9" type="text" placeholder="Street / Area">`);
    applySpellCheck(d);
    for (const id of ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9']) expect(sc(d.querySelector('#' + id)), id).toBe('true');
  });

  it('still switches OFF the real codes, including camelCase names and "no" forms', () => {
    const d = html(`
      <input id="b1" type="text" name="gstNumber">
      <input id="b2" type="text" name="ifscCode">
      <input id="b3" type="text" placeholder="Account No">
      <input id="b4" type="text" placeholder="Reg. No">
      <input id="b5" type="text" aria-label="PAN">
      <input id="b6" type="text" placeholder="Pincode">
      <input id="b7" type="text" placeholder="Enter 6-digit PIN">
      <input id="b8" type="text" placeholder="Date of birth">
      <input id="b9" type="text" name="upiId">`);
    applySpellCheck(d);
    for (const id of ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9']) expect(sc(d.querySelector('#' + id)), id).toBe('false');
  });
});

describe('applySpellCheck: names and sentences that mention "account", "card", "link"...', () => {
  it('keeps spell-check ON when the field is clearly a name or a sentence', () => {
    const d = html(`
      <input id="n1" type="text" placeholder="Account holder name">
      <input id="n2" type="text" name="cardHolderName">
      <input id="n3" type="text" placeholder="Link description">
      <input id="n4" type="text" aria-label="Contact person name" placeholder="Mobile contact name">
      <input id="n5" type="text" placeholder="Email subject">
      <input id="n6" type="text" placeholder="Bank account holder">`);
    applySpellCheck(d);
    for (const id of ['n1', 'n2', 'n3', 'n4', 'n5', 'n6']) expect(sc(d.querySelector('#' + id)), id).toBe('true');
  });

  it('still switches OFF a bare "account", "card", "link", "phone" or "email" field', () => {
    const d = html(`
      <input id="c1" type="text" placeholder="Account">
      <input id="c2" type="text" placeholder="Card">
      <input id="c3" type="text" placeholder="Payment link">
      <input id="c4" type="text" placeholder="Phone">
      <input id="c5" type="text" placeholder="Email address">
      <input id="c6" type="text" placeholder="Account number">
      <input id="c7" type="text" placeholder="Card number">`);
    applySpellCheck(d);
    for (const id of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']) expect(sc(d.querySelector('#' + id)), id).toBe('false');
  });
});

describe('applySpellCheck: a field that changes after it was drawn', () => {
  it('is decided again when its placeholder / type changes (the observer watches attributes)', async () => {
    document.body.innerHTML = '<input id="x" type="text" placeholder="Pincode">';
    stop = startSpellCheck(document);
    const el = document.getElementById('x');
    expect(sc(el)).toBe('false');
    el.setAttribute('placeholder', 'Landmark');
    await new Promise((r) => setTimeout(r, 0));
    expect(sc(el)).toBe('true');
    el.setAttribute('type', 'tel');
    await new Promise((r) => setTimeout(r, 0));
    expect(sc(el)).toBe('false');
  });

  it('does not loop or override a spellcheck value the page wrote itself', async () => {
    document.body.innerHTML = '<input id="y" type="text" spellcheck="false" placeholder="Name">';
    stop = startSpellCheck(document);
    const el = document.getElementById('y');
    el.setAttribute('placeholder', 'Full name');
    await new Promise((r) => setTimeout(r, 0));
    expect(sc(el)).toBe('false');
  });
});

describe('applySpellCheck: codes and identifiers do not', () => {
  it('turns it off by input type', () => {
    const d = html('<input id="t" type="tel"><input id="e" type="email"><input id="n" type="number"><input id="p" type="password"><input id="u" type="url">');
    applySpellCheck(d);
    for (const id of ['t', 'e', 'n', 'p', 'u']) expect(sc(d.querySelector('#' + id)), id).toBe('false');
  });

  it('turns it off for text inputs that hold codes, by name / placeholder / inputmode', () => {
    const d = html(`
      <input id="f1" type="text" placeholder="IFSC Code">
      <input id="f2" type="text" name="gstNumber">
      <input id="f3" type="text" placeholder="Enter Bank Account Number">
      <input id="f4" type="text" placeholder="6-digit ZIP" inputmode="numeric">
      <input id="f5" type="text" placeholder="ABCDE1234F" aria-label="PAN">
      <input id="f6" type="text" placeholder="HSN code">
      <input id="f7" type="text" placeholder="Promo code">`);
    applySpellCheck(d);
    for (const id of ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7']) expect(sc(d.querySelector('#' + id)), id).toBe('false');
  });

  it('data-no-spellcheck always wins', () => {
    const d = html('<textarea id="x" data-no-spellcheck></textarea>');
    applySpellCheck(d);
    expect(sc(d.querySelector('#x'))).toBe('false');
  });
});

describe('explicit markup wins', () => {
  it('never overrides a spellcheck attribute that is already written', () => {
    const d = html('<input id="a" type="text" spellcheck="false"><input id="b" type="tel" spellcheck="true">');
    applySpellCheck(d);
    expect(sc(d.querySelector('#a'))).toBe('false');
    expect(sc(d.querySelector('#b'))).toBe('true');
  });
});

describe('shouldSpellCheck', () => {
  it('ignores non-fields', () => {
    expect(shouldSpellCheck(null)).toBeNull();
    expect(shouldSpellCheck(document.createElement('div'))).toBeNull();
    expect(shouldSpellCheck(document.createElement('select'))).toBeNull();
  });
});

describe('startSpellCheck: fields that appear later (modals, steps, routes)', () => {
  it('marks existing fields immediately and new ones as they are added', async () => {
    document.body.innerHTML = '<input id="old" type="text" placeholder="Full name">';
    stop = startSpellCheck(document);
    expect(sc(document.getElementById('old'))).toBe('true');

    const late = document.createElement('div');
    late.innerHTML = '<input id="late" type="text" placeholder="Landmark"><input id="code" type="text" placeholder="OTP code">';
    document.body.appendChild(late);
    await new Promise((r) => setTimeout(r, 0));
    expect(sc(document.getElementById('late'))).toBe('true');
    expect(sc(document.getElementById('code'))).toBe('false');
  });

  it('is safe to start twice and can be stopped', async () => {
    stop = startSpellCheck(document);
    const again = startSpellCheck(document);
    again();
    stop();
    stop = null;
    document.body.innerHTML = '<input id="n" type="text" placeholder="Name">';
    await new Promise((r) => setTimeout(r, 0));
    expect(document.getElementById('n').getAttribute('spellcheck')).toBeNull(); // observer is off
  });
});
