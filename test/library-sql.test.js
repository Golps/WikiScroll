import assert from 'node:assert/strict';
import test from 'node:test';
import {readCategoryLinks, readLocalFiles, readPages, readTable, sqlRows} from '../scripts/build-library.mjs';

const prefix = 'INSERT INTO example VALUES ';
const schema = columns => ['CREATE TABLE example (', ...columns.map(name => '  `' + name + '` int,'), ') ENGINE=InnoDB;'];

test('long INSERT lines preserve delayed escapes, repeated backslashes and multibyte titles', () => {
  const rows = Array.from({length:4096}, (_, i) => [i, 'שמות_' + i, '', null]);
  const plain = rows.map(([id, title]) => '(' + id + ",'" + title + "','',NULL)").join(',');
  const escaped = String.raw`(4096,'A\\B\'C\tD\nE','\,\(\)\0',-1.25),(4097,'After','שלום',2)`;
  const expected = [...rows, [4096, "A\\B'C\tD\nE", ',()\0', -1.25], [4097, 'After', 'שלום', 2]];
  assert.deepEqual([...sqlRows(prefix + plain + ',' + escaped + ';')], expected);
  assert.deepEqual([...sqlRows(escaped + ';', true)], expected.slice(-2));
});

test('selected columns preserve schema positions after unused escaped strings and numbers', async () => {
  const columns = ['unused', 'id', 'weight', 'title', 'tail'];
  const first = String.raw`('a\\b\'c,()','7',0.03,'A\'B','end')`;
  const second = String.raw`('x\ty',8,NULL,'New\\York',9)`;
  for (const data of [[prefix + first + ',' + second + ';'], [prefix, first + ',', second + ';']]) {
    const rows = [];
    const index = await readTable([...schema(columns), ...data], row => rows.push(row), ['id', 'title']);
    assert.deepEqual(index, {unused:0, id:1, weight:2, title:3, tail:4});
    assert.deepEqual(rows, [
      [undefined, '7', undefined, "A'B", undefined],
      [undefined, 8, undefined, 'New\\York', undefined],
    ]);
  }
});

test('projected readers keep category edges, talk requests and local image names with reordered columns', async () => {
  const links = await readCategoryLinks([
    ...schema(['cl_type','cl_sortkey','cl_target_id','cl_from','cl_to']),
    prefix + String.raw`('subcat','a\'b',1,25,''),('page','\\',2,31,''),('subcat','c',3,25,'Old_name');`,
  ], new Map([[1,'Parent'],[2,'Wikipedia_requested_photographs']]));
  assert.deepEqual(links.edges, [25,'Parent',25,'Old_name']);
  assert.deepEqual([...links.photoTalk], [31]);
  const result = await readPages([
    ...schema(['page_namespace','page_lang','page_title','page_id','page_len']),
    prefix, "(14,NULL,'Child_A',25,123),", "(1,'fr','Talk_A',31,3),", "(6,NULL,'Local.jpg',7,92);",
  ], links);
  assert.deepEqual(result.children, new Map([['Parent',['Child A']],['Old name',['Child A']]]));
  assert.deepEqual(result.photoTitles, new Set(['Talk A']));
  assert.deepEqual(result.localFiles, new Set(['Local.jpg']));
  const files = await readLocalFiles([
    ...schema(['img_metadata','img_name','img_size']),
    prefix + String.raw`('prefix\'),(more','O\'Brien.jpg',34);`,
  ]);
  assert.deepEqual(files, new Set(["O'Brien.jpg"]));
});
