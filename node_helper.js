//
// Module : MMM-SmugMugPhotos
//

'use strict'

const smugmugFetcher = require('./smugmug-fetcher.js')

var NodeHelper = require('node_helper')

module.exports = NodeHelper.create({
  start: function () {
    console.log(this.name + ' started')
    this.config = {}
    this.items = []
    this.tempItems = []
    this.started = false
    this.isScanning = false
    this.index = 0
    this.lastPhotoId = null
    this.scanTimer = null
    this.broadcastTimer = null
  },

  initializeAfterLoading: function (config) {
    this.config = config
    console.log(this.name + ' initialized after loading')

    if (!config.token || !config.tokenSecret) {
      this.sendSocketNotification('AUTHORIZE')
      return
    }

    if (this.scanTimer) {
      clearInterval(this.scanTimer)
    }
    if (this.broadcastTimer) {
      clearInterval(this.broadcastTimer)
      this.broadcastTimer = null
    }

    if (this.items.length > 0) {
      this.startBroadcast()
    } else {
      this.started = false
    }

    this.scanPhotos(config)
    this.scanTimer = setInterval(() => this.scanPhotos(config), this.config.scanInterval)
  },

  startBroadcast: function () {
    if (this.broadcastTimer) {
      clearInterval(this.broadcastTimer)
    }
    this.started = true
    this.broadcast()
    this.broadcastTimer = setInterval(() => this.broadcast(), this.config.refreshInterval)
  },

  scanPhotos: function (config) {
    if (this.isScanning) {
      console.log(this.name + ' scan already in progress, skipping.')
      return
    }
    this.isScanning = true
    this.tempItems = []
    const isInitialFill = this.items.length === 0
    console.log(this.name + ' scanning photos...')
    const self = this
    smugmugFetcher(config, (albumImages) => {
        if (isInitialFill) {
          self.addProgressiveItems(albumImages)
        }
    }).then((items) => {
        self.tempItems = items
        self.isScanning = false
        self.finishedScan()
    }).catch((err) => {
        self.isScanning = false
        self.tempItems = []
        console.error(self.name + ' error scanning photos:', err)
    })
  },

  addProgressiveItems: function (batch) {
    if (!batch || batch.length === 0) {
      return
    }
    const played = this.items.slice(0, this.index)
    const remaining = this.items.slice(this.index).concat(batch)
    this.items = played.concat(this.sortItems(remaining))
    console.log(this.name + ' progressive index updated :', this.items.length)
    if (!this.started) {
      this.startBroadcast()
    }
  },

  socketNotificationReceived: function (notification, payload) {
    switch(notification) {
      case 'INIT':
        this.initializeAfterLoading(payload)
        this.sendSocketNotification('INITIALIZED')
        break
    }
  },

  sortItems: function (items) {
    const sorted = items.slice()
    switch(this.config.sort) {
      case 'time':
        sorted.sort((a, b) => {
          return b.creationTime - a.creationTime
        })
        break
      case 'reverse':
        sorted.sort((a, b) => {
          return a.creationTime - b.creationTime
        })
        break
      case 'random':
        var currentIndex = sorted.length, temporaryValue, randomIndex
        while (0 !== currentIndex) {
          randomIndex = Math.floor(Math.random() * currentIndex);
          currentIndex -= 1
          temporaryValue = sorted[currentIndex]
          sorted[currentIndex] = sorted[randomIndex]
          sorted[randomIndex] = temporaryValue
        }
        break
    }
    return sorted
  },

  finishedScan: function () {
    const sorted = this.sortItems(this.tempItems)
    console.log(this.name + ' scan finished :', sorted.length)
    this.items = sorted
    this.tempItems = []
    this.index = 0
    if (this.items.length > 1 && this.lastPhotoId && this.items[0].id === this.lastPhotoId) {
      this.index = 1
    }
    if (!this.started && this.items.length > 0) {
      this.startBroadcast()
    }
  },

  getNextPhoto: function () {
    if (this.items.length <= 0) {
      console.log('There is no scanned photo currently.')
      return
    }
    var photo = null
    if (typeof this.items[this.index] !== 'undefined') {
      photo = this.items[this.index]
    } else {
      photo = this.items[0]
      this.index = 0
    }
    this.index++
    this.lastPhotoId = photo.id

    var payload = {
      id: photo.id,
      url: photo.url,
      width: photo.width,
      height: photo.height
    }
    console.log('image', photo.url)
    this.sendSocketNotification('NEW_IMAGE', payload)
  },

  broadcast: function () {
    this.getNextPhoto()
  }
})
