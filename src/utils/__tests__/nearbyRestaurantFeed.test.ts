import { describe, expect, it } from 'vitest'
import { nextNearbyFeedCount, sliceNearbyFeed } from '../nearbyRestaurantFeed'

describe('nearbyRestaurantFeed', () => {
  it('starts with eight items and grows eight at a time', () => {
    expect(nextNearbyFeedCount(0, 21)).toBe(8)
    expect(nextNearbyFeedCount(8, 21)).toBe(16)
    expect(nextNearbyFeedCount(16, 21)).toBe(21)
    expect(nextNearbyFeedCount(23, 23)).toBe(23)
  })

  it('does not grow past an empty list', () => {
    expect(nextNearbyFeedCount(0, 0)).toBe(0)
  })

  it('slices only the visible page', () => {
    expect(sliceNearbyFeed(['a', 'b', 'c', 'd', 'e', 'f'], 5)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(sliceNearbyFeed(['a', 'b'], 5)).toEqual(['a', 'b'])
  })
})
