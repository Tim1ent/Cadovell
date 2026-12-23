import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveText} from '../src/cover-match.js';
import {usableRegion} from '../src/cover-regions.js';

test('preserve intentional title variants and correct close lettering',()=>{
  assert.equal(resolveText('blond',['Frank Ocean','Blonde']),'blond');
  assert.equal(resolveText('ADELE2I',['Adele','21']),'ADELE21');
  assert.equal(resolveText('VELVETBALLADS',['','Velvet Ballads']),'VELVET BALLADS');
  assert.equal(resolveText('天龍',['','天龙八部之宿敌']),'天龍');
});
test('filter logos, weak single glyphs and web addresses',()=>{
  const valid=(text,confidence=.95)=>usableRegion({text,confidence,prob:.8});
  for(const text of ['EXPLICIT CONTENT','ADVISORY','www.example.com','....'])assert.equal(valid(text),false);
  assert.equal(valid('雨',.7),false);
  assert.equal(valid('雨'),true);
  assert.equal(valid('天龍',.72),true);
});
