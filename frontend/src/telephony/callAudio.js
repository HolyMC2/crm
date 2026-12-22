// The audio of a WhatsApp call: this browser talks straight to Meta over
// WebRTC. Meta takes one complete description, so the network candidates are
// gathered before it is sent.
const GATHER_MS = 1500
const MICROPHONE = {
  audio: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  },
}

function gathered(connection) {
  if (connection.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, GATHER_MS)
    connection.addEventListener('icegatheringstatechange', () => {
      if (connection.iceGatheringState !== 'complete') return
      clearTimeout(timer)
      resolve()
    })
  })
}

/** Open the microphone and a connection. `onLost` hears that the audio broke for good. */
export async function openAudio({ onLost } = {}) {
  const microphone = await navigator.mediaDevices.getUserMedia(MICROPHONE)
  const connection = new RTCPeerConnection({ bundlePolicy: 'max-bundle' })
  const [track] = microphone.getAudioTracks()
  // Nothing is said until the other side has accepted: Meta drops early audio.
  track.enabled = false
  connection.addTrack(track, microphone)
  const speaker = new Audio()
  speaker.autoplay = true
  let heard = null
  connection.addEventListener('track', (event) => {
    heard = event.streams[0] || new MediaStream([event.track])
    speaker.srcObject = heard
    speaker.play?.().catch(() => {})
  })
  connection.addEventListener('connectionstatechange', () => {
    if (connection.connectionState === 'failed') onLost?.()
  })

  async function describe(description) {
    await connection.setLocalDescription(description)
    await gathered(connection)
    return connection.localDescription.sdp
  }

  return {
    /** Our side of a call the shop places. */
    offer: async () => describe(await connection.createOffer()),
    /** Our side of a call that came in with `sdp`. */
    answer: async (sdp) => {
      await connection.setRemoteDescription({ type: 'offer', sdp })
      return describe(await connection.createAnswer())
    },
    /** The customer's side of a call the shop placed. */
    accept: (sdp) => connection.setRemoteDescription({ type: 'answer', sdp }),
    speak: (on) => (track.enabled = on),
    streams: () => [microphone, heard].filter(Boolean),
    close: () => {
      track.stop()
      connection.close()
      speaker.srcObject = null
    },
  }
}
