const request = require('request-promise')
const baseUrl = 'https://api.smugmug.com'
const nodeFilters = 'start=1&_filter=Name,Type,HasChildren,Uri&_filteruri=Album&_shorturis'
const nodeMaxCount = 999
const imageMaxCount = 999

const shuffle = (items) => {
    const shuffled = items.slice()
    let currentIndex = shuffled.length
    while (currentIndex !== 0) {
        const randomIndex = Math.floor(Math.random() * currentIndex)
        currentIndex -= 1
        const temporaryValue = shuffled[currentIndex]
        shuffled[currentIndex] = shuffled[randomIndex]
        shuffled[randomIndex] = temporaryValue
    }
    return shuffled
}

const findNode = async ({ nodeUri, nodeNames, oauth }) => {
    const children = await request({
        url: `${baseUrl}${nodeUri}!children?count=${nodeMaxCount}&${nodeFilters}`,
        oauth,
        json: true
    })
    const nodes = (children && children.Response && children.Response.Node) || []
    const matches = nodes.reduce(async (acc, data) => {
        const accumulator = await acc
        if (nodeNames.includes(data.Name)) {
            return accumulator.concat([data])
        } else if (data.HasChildren) {
            const childMatches = await findNode({
                nodeUri: data.Uri,
                nodeNames,
                oauth
            })
            return accumulator.concat(childMatches)
        } else {
            return accumulator
        }
    }, Promise.resolve([]))
    return matches
}

const findAlbumImages = async ({ nodeUri, nodeNamesBlacklist = [], oauth, imageSize, onAlbumImages, randomize = false }) => {
    const children = await request({
        url: `${baseUrl}${nodeUri}!children?count=${nodeMaxCount}&${nodeFilters}`,
        oauth,
        json: true
    })
    const nodes = (children && children.Response && children.Response.Node) || []
    const orderedNodes = randomize ? shuffle(nodes) : nodes
    const images = orderedNodes.reduce(async (acc, data) => {
        const accumulator = await acc
        if (nodeNamesBlacklist.includes(data.Name)) {
            console.log(`Excluding node: ${data.Name}`)
            return Promise.resolve(accumulator)
        } else if (data.Type === 'Album' && data.Uris && data.Uris.Album) {
            console.log(`Getting images for album: ${data.Name}`)
            const images = await getImages({
                albumUri: data.Uris.Album,
                oauth,
                imageSize,
                onAlbumImages
            })
            return Promise.resolve(accumulator.concat(images))
        } else if (data.HasChildren) {
            const images = await findAlbumImages({
                nodeUri: data.Uri,
                nodeNamesBlacklist,
                oauth,
                imageSize,
                onAlbumImages,
                randomize
            })
            return Promise.resolve(accumulator.concat(images))
        } else {
            return Promise.resolve(accumulator)
        }
    }, Promise.resolve([]))
    return images
}

const getImages = async ({ albumUri, oauth, imageSize, onAlbumImages }) => {
    const albumImages = await request({
        url: `${baseUrl}${albumUri}!images?count=${imageMaxCount}&start=1&_filter=ArchivedUri,IsVideo,Date,ImageKey,OriginalHeight,OriginalWidth&_filteruri`,
        oauth,
        json: true
    })
    const albumImageList = (albumImages && albumImages.Response && albumImages.Response.AlbumImage) || []
    const images = albumImageList.reduce((acc, data) => {
        if (data.IsVideo || !data.ArchivedUri) {
            return acc
        } else {
            const fileExtensionSeparator = data.ArchivedUri.lastIndexOf('.')
            const fileSizeSeparator = data.ArchivedUri.lastIndexOf('-')
            const lastPathSeparator = data.ArchivedUri.lastIndexOf('/')
            const secondLastPathSeparator = data.ArchivedUri.lastIndexOf('/', lastPathSeparator - 1)
            const sizedPath = data.ArchivedUri.substring(0, secondLastPathSeparator + 1) + 
                imageSize + 
                data.ArchivedUri.substring(lastPathSeparator, fileSizeSeparator + 1) +
                imageSize +
                data.ArchivedUri.substring(fileExtensionSeparator)
            return acc.concat({
                id: data.ImageKey,
                creationTime: Date.parse(data.Date),
                url: sizedPath,
                width: data.OriginalWidth,
                height: data.OriginalHeight
            })
        }
    }, [])
    if (onAlbumImages && images.length > 0) {
        onAlbumImages(images)
    }
    return images
}


const fetcher = async (config, onAlbumImages) => {
    console.log('Fetching smugmug images: ', new Date())
    const oauth = {
        consumer_key: config.apikey,
        consumer_secret: config.secret,
        token: config.token,
        token_secret: config.tokenSecret,
    }
    const user = await request({
        url: `${baseUrl}/api/v2/user/${config.user}?_filter&_filteruri=Node&_shorturis=true`,
        oauth,
        json: true
    })

    const matchedNodes = await findNode({
        nodeUri: user.Response.User.Uris.Node,
        nodeNames: config.nodeNames,
        oauth
    })

    const randomize = config.sort === 'random'
    const orderedMatchedNodes = randomize ? shuffle(matchedNodes) : matchedNodes

    const images = orderedMatchedNodes.reduce(async (acc, data) => {
        const accumulator = await acc
        let images = []
        if (data.Type === 'Album' && data.Uris && data.Uris.Album) {
            console.log(`Getting images for album: ${data.Name}`)
            images = await getImages({
                albumUri: data.Uris.Album,
                oauth,
                imageSize: config.imageSize,
                onAlbumImages
            })
        } else if (data.HasChildren) {
            images = await findAlbumImages({
                nodeUri: data.Uri,
                nodeNamesBlacklist: config.nodeNamesBlacklist,
                oauth,
                imageSize: config.imageSize,
                onAlbumImages,
                randomize
            })
        }
        return Promise.resolve(accumulator.concat(images))
    }, Promise.resolve([]))

    return images
}

module.exports = fetcher
