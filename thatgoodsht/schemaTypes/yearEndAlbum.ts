import React from 'react'
import {defineArrayMember, defineField, defineType} from 'sanity'
import {AlbumEmbedInput} from '../components/AlbumEmbedInput'

type AlbumValue = {spotifyUrl?: string; releaseDate?: string}

export const yearEndAlbumType = defineType({
  name: 'yearEndAlbum',
  title: 'Top 50 of 2026',
  type: 'document',
  fields: [
    defineField({
      name: 'album',
      title: 'Album',
      type: 'object',
      components: {
        input: AlbumEmbedInput,
      },
      fields: [
        defineField({name: 'spotifyUrl', title: 'Spotify URL', type: 'url'}),
        defineField({name: 'appleMusicUrl', title: 'Apple Music URL', type: 'url'}),
        defineField({name: 'albumName', title: 'Album name', type: 'string'}),
        defineField({name: 'albumArtist', title: 'Artist', type: 'string'}),
        defineField({name: 'albumArt', title: 'Album art', type: 'url'}),
        // Having this field is what turns on the date row in AlbumEmbedInput.
        defineField({name: 'releaseDate', title: 'Released', type: 'date'}),
      ],
      validation: (rule) =>
        rule.custom((value) => {
          const album = value as AlbumValue | undefined
          if (!album?.spotifyUrl) return 'Search for an album and select it.'
          if (!album.releaseDate) return 'Add the release date.'
          return true
        }),
    }),
    defineField({
      name: 'review',
      title: 'Review',
      type: 'array',
      of: [
        defineArrayMember({
          type: 'block',
          styles: [{title: 'Normal', value: 'normal'}],
          lists: [],
          marks: {
            decorators: [{title: 'Italic', value: 'em'}],
            annotations: [
              {
                title: 'Link',
                name: 'link',
                type: 'object',
                fields: [
                  defineField({
                    title: 'URL',
                    name: 'href',
                    type: 'url',
                    validation: (rule) => rule.required(),
                  }),
                ],
              },
            ],
          },
        }),
      ],
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'slug',
      title: 'Direct Link',
      type: 'slug',
      description: 'thatgoodsht.com/feature/2026/',
      options: {source: 'album.albumName'},
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'reviewer',
      title: 'Reviewer',
      type: 'string',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'year',
      title: 'Year',
      type: 'number',
      initialValue: 2026,
      hidden: true,
      validation: (rule) => rule.required(),
    }),
  ],
  orderings: [
    {
      title: 'January to December',
      name: 'releaseDateAsc',
      by: [{field: 'album.releaseDate', direction: 'asc'}],
    },
    {
      title: 'Artist A-Z',
      name: 'artistAlpha',
      by: [{field: 'album.albumArtist', direction: 'asc'}],
    },
    {
      title: 'Reviewer A-Z',
      name: 'reviewerAlpha',
      by: [{field: 'reviewer', direction: 'asc'}],
    },
  ],
  preview: {
    select: {
      name: 'album.albumName',
      artist: 'album.albumArtist',
      art: 'album.albumArt',
      reviewer: 'reviewer',
    },
    prepare({name, artist, art, reviewer}) {
      return {
        title: name || 'No album yet',
        subtitle: [artist, reviewer].filter(Boolean).join(' · '),
        media: art ? React.createElement('img', {src: art, alt: ''}) : undefined,
      }
    },
  },
})
