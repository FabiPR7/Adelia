import { describe, expect, it } from 'vitest'
import { nextNearbyFeedCount, sliceNearbyFeed } from '../nearbyRestaurantFeed'

describe('nearbyRestaurantFeed', () => {
  it('starts with twenty items and grows twenty at a time', () => {
    expect(nextNearbyFeedCount(0, 53)).toBe(20)
    expect(nextNearbyFeedCount(20, 53)).toBe(40)
    expect(nextNearbyFeedCount(40, 53)).toBe(53)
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
