import assert from 'node:assert/strict'
import test from 'node:test'
import { isCatalogTitle, matchesTitle, searchableGroups, titledName, titleGroups, titleSchema } from '../lib/titles.mjs'

test('all categorized titles are distinct and accepted by the shared schema', () => {
  const entries = titleGroups.slice(2).flatMap(group => group.items)
  assert.equal(entries.length, 155)
  assert.equal(new Set(entries).size, entries.length)
  for (const item of entries) assert.equal(titleSchema.parse(item), item)
  for (const item of titleGroups[1].items) assert.ok(isCatalogTitle(item))
})

test('search accepts abbreviations and expanded professional, combined and rank titles', () => {
  for (const [item, term] of [
    ['Barr.', 'Barrister'], ['Chief Engr.', 'chief engineer'], ['Hon. Justice', 'honourable justice'],
    ['Rev. Fr.', 'reverend father'], ['HRM', 'her royal majesty'], ['Lt. Col.', 'lieutenant colonel'],
    ['IGP', 'inspector general'], ['Prof. (Mrs.)', 'PROF.'], ['Chief Dr.', 'chief dr'],
  ]) assert.ok(matchesTitle(item, term), term)
  assert.equal(matchesTitle('Chief', 'Barrister'), false)
  assert.equal(searchableGroups.flatMap(group => group.items).filter(item => item === 'Barr.').length, 1)
})

test('custom titles, no title and Unicode are supported without allowing markup or control characters', () => {
  for (const value of ['', 'AJR Otunba', 'AJR Chief', 'Chief (Dr.) Engr.', 'High Chief Barr.', 'Otunba (Prof.)', 'His Royal Majesty Oba', 'Ọ̀gá Ààrẹ']) {
    assert.equal(titleSchema.parse(value), value.normalize())
    assert.equal(isCatalogTitle(value), false)
  }
  for (const value of ['<script>', 'A\nB', '...', '123', 'A'.repeat(41)]) assert.equal(titleSchema.safeParse(value).success, false)
})

test('display names include the selected title once and preserve unrelated names', () => {
  assert.equal(titledName('Chief (Dr.) Engr.', 'Chief Dr Engr Bola Ade'), 'Chief (Dr.) Engr. Bola Ade')
  assert.equal(titledName('Dr.', 'dr. Dr. Ada'), 'Dr. Ada')
  assert.equal(titledName('Dr.', 'Drew'), 'Dr. Drew')
  assert.equal(titledName('', '  Adé '), 'Adé')
})
