import { describe, expect, it } from 'vitest';
import {
  EXPLORE_PAGE_SIZE,
  exploreCategoryParam,
  exploreSearchParam,
  nextExplorePageOffset,
} from '../explorePacksPaging';

describe('nextExplorePageOffset', () => {
  const fullPage = Array.from({ length: EXPLORE_PAGE_SIZE }, (_, i) => i);

  it('asks for the page after the loaded ones when the last page was full', () => {
    expect(nextExplorePageOffset({ pages: [fullPage, fullPage, fullPage] })).toBe(
      3 * EXPLORE_PAGE_SIZE,
    );
  });

  it('stops when the last page was short', () => {
    expect(nextExplorePageOffset({ pages: [fullPage, [1, 2]] })).toBeUndefined();
  });

  it('stops when the last page was empty', () => {
    expect(nextExplorePageOffset({ pages: [fullPage, []] })).toBeUndefined();
  });

  it('stops when nothing is loaded', () => {
    expect(nextExplorePageOffset({ pages: [] })).toBeUndefined();
  });

  it('honours a custom page size', () => {
    expect(nextExplorePageOffset({ pages: [[1, 2, 3]], pageSize: 3 })).toBe(3);
  });
});

describe('exploreCategoryParam', () => {
  it('maps the all option to no filter', () => {
    expect(exploreCategoryParam('all')).toBeUndefined();
  });

  it('passes a real category through', () => {
    expect(exploreCategoryParam('hiking')).toBe('hiking');
  });
});

describe('exploreSearchParam', () => {
  it('drops blank input', () => {
    expect(exploreSearchParam('   ')).toBeUndefined();
  });

  it('trims the term', () => {
    expect(exploreSearchParam('  ultralight ')).toBe('ultralight');
  });
});
