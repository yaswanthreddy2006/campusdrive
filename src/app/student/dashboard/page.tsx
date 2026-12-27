'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession, signOut } from 'next-auth/react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import {
  Bus,
  MapPin,
  Users,
  CreditCard,
  QrCode,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  LogOut,
  ArrowRight,
  Sparkles,
  Ticket,
  ChevronDown,
  Camera,
  X,
  Crosshair,
  Phone,
  PhoneCall,
  Navigation,
} from 'lucide-react'
import { ShuttleItem } from '@/features/student/components/DriverMap'

const DriverMap = dynamic(() => import('@/features/student/components/DriverMap'), { ssr: false })
const QrScanner = dynamic(() => import('@/features/booking/components/QrScanner'), { ssr: false })

interface LocationItem {
  id: string
  name: string
  latitude: number
  longitude: number
}

interface BookingItem {
  id: string
  vehicleId: string
  seatsBooked: number
  fareAmount: number
  paymentMethod: string
  paymentStatus: string
  status: string
  createdAt: string
  pickup: LocationItem
  drop: LocationItem
  vehicle?: {
    id?: string
    vehicleNumber?: string
    driver?: {
      name?: string | null
      phone?: string | null
    } | null
  } | null
}

// Calculate distance in meters between two GPS coordinates using Haversine formula
function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371e3
  const φ1 = (lat1 * Math.PI) / 180
  const φ2 = (lat2 * Math.PI) / 180
  const Δφ = ((lat2 - lat1) * Math.PI) / 180
  const Δλ = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return Math.round(R * c)
}

export default function StudentDashboardPage() {
  const router = useRouter()
  const { data: session, status: authStatus } = useSession()

  // Redirect administrator to admin dashboard if they land on student dashboard
  useEffect(() => {
    if (authStatus === 'authenticated' && session?.user) {
      const email = session.user.email?.toLowerCase().trim()
      const isAdmin = session.user.role === 'ADMIN' || email === 'yaswanthputluru@gmail.com'
      if (isAdmin) {
        router.replace('/admin/dashboard')
      }
    }
  }, [authStatus, session, router])

  // Safely persist last_role once student session is active
  useEffect(() => {
    if (authStatus === 'authenticated' && session?.user && typeof document !== 'undefined') {
      const email = session.user.email?.toLowerCase().trim()
      const isAdmin = session.user.role === 'ADMIN' || email === 'yaswanthputluru@gmail.com'
      if (!isAdmin) {
        document.cookie = 'last_role=student; path=/; max-age=31536000; SameSite=Lax'
      } else {
        document.cookie = 'last_role=admin; path=/; max-age=31536000; SameSite=Lax'
      }
    }
  }, [authStatus, session?.user])

  const [locations, setLocations] = useState<LocationItem[]>([])
  const [pickupId, setPickupId] = useState<string>('')
  const [dropId, setDropId] = useState<string>('')
  const [seatsBooked, setSeatsBooked] = useState<number>(1)

  const [loadingLocations, setLoadingLocations] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [driverCancelledMsg, setDriverCancelledMsg] = useState<string | null>(null)
  const [studentIdState, setStudentIdState] = useState<string | null>(null)

  const [activeBooking, setActiveBooking] = useState<BookingItem | null>(null)
  const [pastBookings, setPastBookings] = useState<BookingItem[]>([])
  const [showQRModal, setShowQRModal] = useState(false)

  const [showScannerModal, setShowScannerModal] = useState(false)
  const [boardingConfirmedMsg, setBoardingConfirmedMsg] = useState<string | null>(null)

  const [activeShuttles, setActiveShuttles] = useState<ShuttleItem[]>([])
  const [selectedDriverVehicleId, setSelectedDriverVehicleId] = useState<string | null>(null)

  // Student GPS Location State
  const [studentLocation, setStudentLocation] = useState<{
    lat: number
    lng: number
    accuracy?: number
  } | null>(null)
  const [locationPermissionPrompt, setLocationPermissionPrompt] = useState(false)
  const [locatingStudent, setLocatingStudent] = useState(false)

  // Request Student Real Device GPS
  const requestStudentLocation = useCallback(() => {
    if (typeof window === 'undefined' || !navigator.geolocation) return
    setLocatingStudent(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }
        setStudentLocation(coords)
        setLocatingStudent(false)
        setLocationPermissionPrompt(false)

        // Automatically select the nearest campus stop as pickup
        if (locations.length > 0) {
          let closestStop = locations[0]
          let minDistance = Infinity
          locations.forEach((loc) => {
            const dist = Math.hypot(loc.latitude - coords.lat, loc.longitude - coords.lng)
            if (dist < minDistance) {
              minDistance = dist
              closestStop = loc
            }
          })
          if (closestStop) {
            setPickupId(closestStop.id)
          }
        }
      },
      (err) => {
        console.warn('Student GPS lookup notice:', err.message)
        setLocatingStudent(false)
        setLocationPermissionPrompt(true)
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    )
  }, [locations])

  // Check geolocation permission on mount
  useEffect(() => {
    if (typeof window !== 'undefined' && 'permissions' in navigator) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((perm) => {
          if (perm.state === 'granted') {
            requestStudentLocation()
          } else {
            setLocationPermissionPrompt(true)
          }
        })
        .catch(() => setLocationPermissionPrompt(true))
    } else {
      setLocationPermissionPrompt(true)
    }
  }, [requestStudentLocation])

  // Fetch campus locations
  useEffect(() => {
    async function loadLocations() {
      try {
        const res = await fetch('/api/locations')
        const data = await res.json()
        if (data.locations && data.locations.length > 0) {
          setLocations(data.locations)
          const mainGate = data.locations.find((l: LocationItem) => l.name === 'Main Gate')
          const defaultDrop = data.locations.find((l: LocationItem) => l.name === 'Library') || data.locations[1]
          setPickupId(mainGate ? mainGate.id : data.locations[0].id)
          if (defaultDrop) {
            setDropId(defaultDrop.id)
          }
        }
      } catch (err) {
        console.error('Failed to load locations:', err)
      } finally {
        setLoadingLocations(false)
      }
    }

    loadLocations()
    fetchStudentBookings()
    fetchActiveShuttles()

    // Background sync heartbeat (6s) while real-time SSE delivers instant sub-second events!
    const interval = setInterval(() => {
      fetchActiveShuttles()
      fetchStudentBookings()
    }, 6000)

    return () => clearInterval(interval)
  }, [])

  // Real-Time SSE Listener for Instant Driver Approvals, Rejections, Boarding, and GPS
  useEffect(() => {
    if (typeof window === 'undefined') return
    const studentId = (session?.user as { id?: string })?.id || studentIdState
    const studentChannel = studentId ? `student_${studentId}` : '*'
    const channels = `${studentChannel},shuttles_gps`

    let es: EventSource | null = null
    try {
      es = new EventSource(`/api/realtime?channels=${channels}`)

      es.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data)
          if (msg.event === 'booking_updated' || msg.event === 'booking_created') {
            if (msg.data) {
              const bData = msg.data
              if (
                bData.status === 'CANCELLED' ||
                bData.status === 'REJECTED'
              ) {
                if (bData.paymentStatus === 'CANCELLED_BY_DRIVER' || bData.status === 'REJECTED') {
                  setDriverCancelledMsg('Your driver has cancelled the ride. Please book another available driver or shuttle.')
                }
              } else {
                setDriverCancelledMsg(null)
              }
              setActiveBooking(bData)
            }
            fetchStudentBookings()
          } else if (msg.event === 'duty_status_changed') {
            if (msg.data) {
              if (msg.data.isOnline === false && msg.data.vehicleId) {
                setActiveShuttles((prev) => prev.filter((s) => s.id !== msg.data.vehicleId))
              } else if (msg.data.isOnline === true && msg.data.vehicle) {
                setActiveShuttles((prev) => {
                  const exists = prev.some((s) => s.id === msg.data.vehicle.id)
                  if (!exists) return [msg.data.vehicle, ...prev]
                  return prev.map((s) => (s.id === msg.data.vehicle.id ? msg.data.vehicle : s))
                })
              }
            }
            fetchActiveShuttles()
          } else if (msg.event === 'seats_updated') {
            if (msg.data?.vehicleId && typeof msg.data.availableSeats === 'number') {
              setActiveShuttles((prev) =>
                prev.map((s) =>
                  s.id === msg.data.vehicleId
                    ? { ...s, availableSeats: msg.data.availableSeats }
                    : s
                )
              )
            }
            fetchActiveShuttles()
          } else if (msg.event === 'shuttle_moved' && msg.data) {
            const moved = msg.data
            if (moved.isOnline === false) {
              setActiveShuttles((prev) => prev.filter((s) => s.id !== moved.id))
            } else {
              setActiveShuttles((prev) => {
                const exists = prev.some((s) => s.id === moved.id)
                if (!exists) {
                  fetchActiveShuttles()
                  return prev
                }
                return prev.map((s) =>
                  s.id === moved.id
                    ? {
                        ...s,
                        currentLat: moved.currentLat,
                        currentLng: moved.currentLng,
                        availableSeats: moved.availableSeats ?? s.availableSeats,
                      }
                    : s
                )
              })
            }
          }
        } catch {
          // Resilient stream handling
        }
      }
    } catch (err) {
      console.warn('Student SSE listener notice:', err)
    }

    return () => {
      if (es) es.close()
    }
  }, [session?.user, studentIdState])

  // Fetch active shuttles for map
  async function fetchActiveShuttles() {
    try {
      const res = await fetch('/api/shuttles/active')
      const data = await res.json()
      if (data.shuttles) {
        setActiveShuttles(data.shuttles)
        setSelectedDriverVehicleId((prev) => {
          if (prev && data.shuttles.some((s: ShuttleItem) => s.id === prev)) {
            return prev
          }
          return data.shuttles[0]?.id || null
        })
      }
    } catch (err) {
      console.error('Failed to fetch active shuttles:', err)
    }
  }

  const [cancelling, setCancelling] = useState(false)

  // Fetch student bookings
  async function fetchStudentBookings() {
    try {
      const res = await fetch('/api/bookings/student')
      const data = await res.json()
      if (data.studentId && !studentIdState) {
        setStudentIdState(data.studentId)
      }
      if (data.bookings && data.bookings.length > 0) {
        const active = data.bookings.find(
          (b: BookingItem) =>
            b.status === 'REQUESTED' ||
            b.status === 'ACCEPTED' ||
            b.status === 'RESERVED' ||
            b.status === 'BOARDED'
        )
        if (active) {
          setActiveBooking(active)
          setPastBookings(data.bookings.filter((b: BookingItem) => b.id !== active.id))
        } else {
          // If no active booking, check if latest booking was driver cancelled
          const latest = data.bookings[0]
          if (
            latest &&
            (latest.status === 'REJECTED' || latest.paymentStatus === 'CANCELLED_BY_DRIVER')
          ) {
            setActiveBooking(latest)
            setDriverCancelledMsg('Your driver has cancelled the ride. Please book another available driver or shuttle.')
            setPastBookings(data.bookings.slice(1))
          } else {
            setActiveBooking(null)
            setPastBookings(data.bookings)
          }
        }
      } else {
        setActiveBooking(null)
      }
    } catch (err) {
      console.error('Failed to fetch bookings:', err)
    }
  }

  const handleCancelBooking = async (bookingId: string) => {
    setCancelling(true)
    setError(null)
    try {
      const res = await fetch('/api/bookings/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, cancelledBy: 'STUDENT' }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Failed to cancel booking.')
      }
      setActiveBooking(null)
      setDriverCancelledMsg(null)
      setSuccessMsg('Booking request cancelled successfully.')
      fetchStudentBookings()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to cancel booking.')
    } finally {
      setCancelling(false)
    }
  }

  const hasActiveBooking = Boolean(
    activeBooking && (
      activeBooking.status === 'REQUESTED' ||
      activeBooking.status === 'ACCEPTED' ||
      activeBooking.status === 'RESERVED' ||
      activeBooking.status === 'BOARDED'
    )
  )

  const isSameLocation = pickupId !== '' && pickupId === dropId
  const totalFare = seatsBooked * 10

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSuccessMsg(null)

    if (hasActiveBooking) {
      setError('You already have an active shuttle booking. Please complete or cancel your current ride before booking again.')
      return
    }

    if (activeShuttles.length === 0) {
      setError('Sorry, no drivers are on duty right now. Please try again later.')
      return
    }

    if (isSameLocation) {
      setError('Pickup and Drop-off locations cannot be the same stop.')
      return
    }

    setSubmitting(true)

    try {
      const targetVehicleId = selectedDriverVehicleId || (activeShuttles.length > 0 ? activeShuttles[0].id : undefined)
      const res = await fetch('/api/bookings/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pickupId,
          dropId,
          seatsBooked,
          vehicleId: targetVehicleId,
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error || 'Seat reservation failed.')
      }

      setSuccessMsg('Booking request sent. Please wait for the driver to respond')
      setDriverCancelledMsg(null)
      setActiveBooking(data.booking)
      fetchStudentBookings()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Reservation failed.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleQrScanSuccess = async (scannedText: string) => {
    setShowScannerModal(false)
    if (!activeBooking) return

    try {
      const res = await fetch('/api/bookings/board', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: activeBooking.id,
          vehicleId: scannedText,
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error || 'Boarding verification failed.')
      }

      setBoardingConfirmedMsg(data.message || 'Boarding Confirmed! Driver notified.')
      setActiveBooking(data.booking)
      fetchStudentBookings()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Boarding verification failed.')
    }
  }

  const handleSelectStop = useCallback(
    (stopName: string) => {
      const loc = locations.find((l) => l.name.toLowerCase() === stopName.toLowerCase())
      if (loc) {
        setPickupId(loc.id)
      }
    },
    [locations]
  )

  const selectedShuttle =
    activeShuttles.find(
      (s) => s.id === (selectedDriverVehicleId || activeBooking?.vehicleId)
    ) || activeShuttles[0]

  const currentPickup = locations.find((l) => l.id === pickupId)

  let selectedShuttleDistance: number | null = null
  let selectedShuttleEta: number | null = null

  if (
    selectedShuttle &&
    selectedShuttle.currentLat &&
    selectedShuttle.currentLng &&
    currentPickup
  ) {
    selectedShuttleDistance = calculateDistanceMeters(
      selectedShuttle.currentLat,
      selectedShuttle.currentLng,
      currentPickup.latitude,
      currentPickup.longitude
    )
    selectedShuttleEta = Math.max(1, Math.round(selectedShuttleDistance / 250))
  }

  const studentName = session?.user?.name || 'KLU Student'
  const studentEmail = session?.user?.email || 'student@klu.ac.in'

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between selection:bg-blue-500 selection:text-white">
      {/* Background ambient glows */}
      <div className="fixed top-0 left-1/2 -translate-x-1/2 w-full max-w-5xl h-80 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="fixed bottom-0 right-0 w-80 h-80 bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />

      {/* Header */}
      <header className="sticky top-0 z-40 backdrop-blur-md bg-slate-950/80 border-b border-slate-800/80 px-3 sm:px-8 py-3">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shrink-0">
              <Bus className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <span className="font-extrabold text-xs sm:text-sm text-white tracking-tight truncate block">
                KARE Shuttle Pool
              </span>
              <span className="block text-[9px] sm:text-[10px] text-blue-400 font-mono truncate">
                Student Portal
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="hidden sm:flex flex-col text-right">
              <span className="text-xs font-semibold text-slate-200">{studentName}</span>
              <span className="text-[10px] text-slate-400 font-mono">{studentEmail}</span>
            </div>

            {authStatus === 'authenticated' && (
              <button
                onClick={() => signOut()}
                className="p-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-red-500/40 text-slate-300 hover:text-red-400 transition-colors"
                title="Sign Out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Body */}
      <main className="relative z-10 max-w-xl lg:max-w-6xl mx-auto px-3 sm:px-6 py-6 sm:py-8 flex-1 w-full space-y-6">
        
        {/* Welcome Greeting Card */}
        <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-blue-950/60 via-slate-900 to-indigo-950/60 border border-blue-500/20 shadow-xl backdrop-blur-md flex items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-500/10 border border-blue-500/30 text-[10px] font-bold text-blue-400">
              <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
              <span>Welcome to KARE Commute</span>
            </div>
            <h1 className="text-base sm:text-xl font-bold text-white tracking-tight truncate">
              Hello, {studentName.split(' ')[0]} 👋
            </h1>
            <p className="text-xs text-slate-400">
              Book shuttle seats & track live GPS on Kalasalingam campus.
            </p>
          </div>
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
            <Bus className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
        </div>

        {/* Boarding Confirmed Banner Modal */}
        {boardingConfirmedMsg && (
          <div className="p-4 rounded-3xl bg-emerald-950/90 border border-emerald-500/50 text-emerald-200 text-xs shadow-2xl flex items-center justify-between animate-fadeIn">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
                <CheckCircle2 className="w-6 h-6 animate-bounce" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-white">Boarding Confirmed!</h4>
                <p className="text-[11px] text-emerald-300">Driver notified. Have a safe campus ride!</p>
              </div>
            </div>
            <button
              onClick={() => setBoardingConfirmedMsg(null)}
              className="p-1 rounded-lg bg-emerald-900/60 hover:bg-emerald-800 text-emerald-200 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Driver Cancelled Standalone Alert */}
        {driverCancelledMsg && (!activeBooking || activeBooking.status === 'CANCELLED' || activeBooking.status === 'REJECTED') && (
          <div className="p-4 rounded-3xl bg-red-950/90 border border-red-500/50 text-red-200 text-xs shadow-2xl flex items-center justify-between animate-fadeIn">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-red-500/20 border border-red-500/40 flex items-center justify-center text-red-400 shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-400 animate-pulse" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-white">Your driver has cancelled the ride. Please book another available driver or shuttle.</h4>
                <p className="text-[11px] text-red-300">The cancelled booking has been released. You may choose any online shuttle and book again.</p>
              </div>
            </div>
            <button
              onClick={() => setDriverCancelledMsg(null)}
              className="p-1 rounded-lg bg-red-900/60 hover:bg-red-800 text-red-200 shrink-0"
              title="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Turn on Location Access Banner */}
        {locationPermissionPrompt && !studentLocation && (
          <div className="p-4 rounded-3xl bg-blue-950/80 border border-blue-500/40 text-xs shadow-2xl backdrop-blur-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 animate-fadeIn">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-blue-500/20 border border-blue-500/40 flex items-center justify-center text-blue-400 shrink-0">
                <MapPin className="w-5 h-5 animate-bounce" />
              </div>
              <div className="min-w-0">
                <h4 className="font-bold text-sm text-white">Turn On Device Location</h4>
                <p className="text-[11px] text-blue-200/80 leading-relaxed">
                  Enable GPS to view your live position on the campus satellite map and automatically highlight your nearest shuttle stop.
                </p>
              </div>
            </div>
            <button
              onClick={requestStudentLocation}
              disabled={locatingStudent}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs shrink-0 transition-all flex items-center justify-center gap-2 shadow-lg shadow-blue-950/50 disabled:opacity-50"
            >
              {locatingStudent ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Detecting GPS...</span>
                </>
              ) : (
                <>
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>Turn On GPS</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* 2-Column Responsive Desktop Grid */}
        <div className="lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start space-y-6 lg:space-y-0">
          
          {/* Left Column: Map & Active Ticket */}
          <div className="lg:col-span-7 space-y-5">

            {/* When No Drivers Available */}
            {activeShuttles.length === 0 && (
              <div className="p-4 sm:p-5 rounded-3xl bg-slate-900/90 border border-amber-500/30 shadow-2xl space-y-3 animate-fadeIn">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3 flex-wrap gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 font-bold shrink-0">
                      <Bus className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="font-extrabold text-sm sm:text-base text-white truncate">
                          Sorry, no drivers are on duty right now. Please try again later.
                        </h3>
                        <span className="text-[9px] px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400 font-bold flex items-center gap-1 shrink-0 uppercase">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-500"></span>
                          0 Shuttles Online
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 truncate">
                        All campus shuttle drivers are currently off duty. Please try again later.
                      </p>
                    </div>
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800/80 text-xs text-slate-300 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0"></span>
                  <span>Live GPS tracking and ride reservations will activate as soon as a driver comes on duty.</span>
                </div>
              </div>
            )}

            {/* Live Driver Telemetry & Contact Card for Students */}
            {selectedShuttle && (
              <div className="p-4 sm:p-5 rounded-3xl bg-slate-900/90 border border-amber-500/40 shadow-2xl space-y-3.5 animate-fadeIn">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3 flex-wrap gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 font-bold shrink-0">
                      <Bus className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="font-extrabold text-sm sm:text-base text-white truncate">
                          {selectedShuttle.vehicleNumber}
                        </h3>
                        <span className="text-[9px] px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-bold flex items-center gap-1 shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping"></span>
                          LIVE GPS
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 truncate">
                        Driver: <strong className="text-white">{selectedShuttle.driver.name}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2.5 py-1 rounded-xl bg-slate-950 border border-slate-800 text-[11px] font-mono font-bold text-amber-400">
                      {selectedShuttle.availableSeats}/{selectedShuttle.capacity} Seats Free
                    </span>

                    {selectedShuttle.driver.phone && (
                      <a
                        href={`tel:${selectedShuttle.driver.phone}`}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 transition-colors shadow-md shadow-emerald-950/40"
                        title="Call Shuttle Driver"
                      >
                        <PhoneCall className="w-3.5 h-3.5" />
                        <span>Call Driver</span>
                      </a>
                    )}
                  </div>
                </div>

                {/* Real-time Distance & ETA to Selected Pickup Stop */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800/80 flex items-center justify-between">
                    <span className="text-slate-400 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      Distance to Pickup:
                    </span>
                    <span className="font-bold text-blue-300 font-mono">
                      {selectedShuttleDistance !== null
                        ? `${selectedShuttleDistance}m (~${selectedShuttleEta} min ETA)`
                        : 'Tracking active'}
                    </span>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800/80 flex items-center justify-between">
                    <span className="text-slate-400 flex items-center gap-1.5">
                      <Navigation className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      Live Status:
                    </span>
                    <span className="font-bold text-emerald-400 flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                      Broadcasting on Campus
                    </span>
                  </div>
                </div>

                {/* Multiple Active Shuttles Selector Pills */}
                {activeShuttles.length > 1 && (
                  <div className="pt-1 flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider mr-1">
                      Online Shuttles:
                    </span>
                    {activeShuttles.map((shuttle) => (
                      <button
                        key={shuttle.id}
                        type="button"
                        onClick={() => setSelectedDriverVehicleId(shuttle.id)}
                        className={`px-2.5 py-1 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all ${
                          selectedShuttle?.id === shuttle.id
                            ? 'bg-amber-500 text-slate-950 font-bold shadow-md shadow-amber-950/40'
                            : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                        }`}
                      >
                        <Bus className="w-3 h-3" />
                        <span>{shuttle.vehicleNumber}</span>
                        <span className="text-[10px] opacity-80 font-mono">
                          ({shuttle.availableSeats} seats)
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Live GPS Shuttle Campus Map */}
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  Live Satellite GPS Shuttle Tracking
                </h2>
                <div className="flex items-center gap-2">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 ${
                    activeShuttles.length > 0
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                      : 'bg-slate-800 border-slate-700 text-slate-400'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${activeShuttles.length > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`}></span>
                    {activeShuttles.length > 0 ? `${activeShuttles.length} Shuttles Online` : '0 Shuttles Online'}
                  </span>
                  <span className="text-[10px] text-slate-400 font-medium hidden sm:flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                    Telemetry active (5s)
                  </span>
                </div>
              </div>

              <DriverMap
                shuttles={activeShuttles}
                activeVehicleId={selectedShuttle?.id || activeBooking?.vehicleId}
                userLocation={studentLocation}
                onRequestLocation={requestStudentLocation}
                onSelectShuttle={(shuttle) => setSelectedDriverVehicleId(shuttle.id)}
                onSelectStop={handleSelectStop}
              />
            </div>

            {/* Active Ticket Banner */}
            {activeBooking && (
              <div className="p-4 sm:p-5 rounded-3xl bg-slate-900/90 border border-emerald-500/40 shadow-2xl shadow-emerald-950/30 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <Ticket className="w-5 h-5 text-emerald-400 shrink-0" />
                    <span className="font-bold text-sm text-white">Shuttle Ride Status</span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider shrink-0 border ${
                      activeBooking.status === 'REQUESTED'
                        ? 'bg-amber-500/10 border-amber-500/40 text-amber-400 animate-pulse'
                        : activeBooking.status === 'REJECTED' || (activeBooking.status === 'CANCELLED' && activeBooking.paymentStatus === 'CANCELLED_BY_DRIVER')
                        ? 'bg-red-500/10 border-red-500/40 text-red-400'
                        : activeBooking.status === 'CANCELLED'
                        ? 'bg-slate-500/10 border-slate-500/40 text-slate-400'
                        : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                    }`}
                  >
                    {activeBooking.status === 'REQUESTED'
                      ? 'Pending'
                      : activeBooking.status === 'ACCEPTED' || activeBooking.status === 'RESERVED'
                      ? 'Accepted'
                      : activeBooking.status === 'REJECTED' || (activeBooking.status === 'CANCELLED' && activeBooking.paymentStatus === 'CANCELLED_BY_DRIVER')
                      ? 'Driver Cancelled'
                      : activeBooking.status === 'COMPLETED'
                      ? 'Completed'
                      : activeBooking.status === 'BOARDED'
                      ? 'Boarded'
                      : activeBooking.status}
                  </span>
                </div>

                {/* Status Notice Message */}
                {activeBooking.status === 'REQUESTED' && (
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-1 text-xs text-amber-300">
                    <p className="font-bold flex items-center gap-1.5 text-amber-400">
                      <span className="relative flex h-2.5 w-2.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500"></span>
                      </span>
                      Booking request sent. Please wait for the driver to respond
                    </p>
                    <p className="text-[11px] text-amber-200/90 leading-relaxed">
                      Your booking request has been sent to the shuttle driver for approval. Please wait for the driver to confirm.
                    </p>
                  </div>
                )}

                {(activeBooking.status === 'REJECTED' || (activeBooking.status === 'CANCELLED' && activeBooking.paymentStatus === 'CANCELLED_BY_DRIVER')) && (
                  <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 space-y-2 text-xs text-red-300 animate-fadeIn">
                    <p className="font-bold text-red-400 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                      Your driver has cancelled the ride. Please book another available driver or shuttle.
                    </p>
                    <p className="text-[11px] text-red-200/90 leading-relaxed">
                      The held seats have been automatically released. You can select another available driver or shuttle on the right and book a ride now.
                    </p>
                    <button
                      onClick={() => {
                        setActiveBooking(null)
                        setDriverCancelledMsg(null)
                      }}
                      className="py-1.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-red-500/40 text-white font-semibold text-xs transition-colors"
                    >
                      Book Another Available Shuttle
                    </button>
                  </div>
                )}

                {(activeBooking.status === 'ACCEPTED' || activeBooking.status === 'RESERVED') && (
                  <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
                    <p className="font-bold text-emerald-400">
                      Ride Accepted by Driver!
                    </p>
                    <p className="text-[11px] text-emerald-200/90 leading-relaxed">
                      Your seat is confirmed. Show your boarding pass QR code or scan the vehicle QR code when the shuttle arrives.
                    </p>
                  </div>
                )}

                {activeBooking.status === 'COMPLETED' && (
                  <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
                    <p className="font-bold text-emerald-400">
                      Ride Completed!
                    </p>
                    <p className="text-[11px] text-emerald-200/90 leading-relaxed">
                      You have arrived at your destination stop. Have a wonderful day on campus!
                    </p>
                    <button
                      onClick={() => {
                        setActiveBooking(null)
                        setDriverCancelledMsg(null)
                      }}
                      className="mt-1.5 py-1 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-emerald-500/40 text-white font-semibold text-xs transition-colors"
                    >
                      Book New Shuttle
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 xs:grid-cols-2 gap-3 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <span className="text-slate-400">Pickup Stop</span>
                    <p className="font-semibold text-slate-200 flex items-center gap-1 truncate">
                      <MapPin className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span className="truncate">{activeBooking.pickup?.name || 'Pickup Stop'}</span>
                    </p>
                  </div>

                  <div className="space-y-0.5 min-w-0">
                    <span className="text-slate-400">Drop Stop</span>
                    <p className="font-semibold text-slate-200 flex items-center gap-1 truncate">
                      <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate">{activeBooking.drop?.name || 'Drop Stop'}</span>
                    </p>
                  </div>

                  <div className="space-y-0.5 min-w-0">
                    <span className="text-slate-400">Shuttle & Driver</span>
                    <p className="font-semibold text-slate-200 truncate flex items-center gap-2">
                      <span>
                        {activeBooking.vehicle?.vehicleNumber || 'Shuttle'}
                        {activeBooking.vehicle?.driver?.name
                          ? ` (${activeBooking.vehicle.driver.name.split(' ')[0]})`
                          : ''}
                      </span>
                      {activeBooking.vehicle?.driver?.phone && (
                        <a
                          href={`tel:${activeBooking.vehicle.driver.phone}`}
                          className="px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-400 hover:text-emerald-300 font-bold flex items-center gap-1 text-[10px] shrink-0 transition-colors"
                          title="Call Driver"
                        >
                          <Phone className="w-2.5 h-2.5" />
                          <span>Call</span>
                        </a>
                      )}
                    </p>
                  </div>

                  <div className="space-y-0.5 min-w-0">
                    <span className="text-slate-400">Seats / Fare</span>
                    <p className="font-semibold text-amber-400 truncate">
                      {activeBooking.seatsBooked} Seat(s) • ₹{activeBooking.fareAmount}
                    </p>
                  </div>
                </div>

                {/* Scan Vehicle QR to Board Button (For ACCEPTED or RESERVED Tickets) */}
                {(activeBooking.status === 'ACCEPTED' || activeBooking.status === 'RESERVED') && (
                  <button
                    id="scan-vehicle-qr-btn"
                    onClick={() => setShowScannerModal(true)}
                    className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-slate-950 font-bold text-xs shadow-lg transition-all flex items-center justify-center gap-2"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Scan Vehicle QR to Board</span>
                  </button>
                )}

                {/* Digital Ticket QR Button (For ACCEPTED, RESERVED, or BOARDED Tickets) */}
                {activeBooking.status !== 'REQUESTED' && activeBooking.status !== 'REJECTED' && (
                  <button
                    onClick={() => setShowQRModal(!showQRModal)}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500/20 text-emerald-300 font-semibold text-xs transition-all flex items-center justify-center gap-2"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>{showQRModal ? 'Hide Digital Ticket QR' : 'Show Boarding Pass QR Code'}</span>
                  </button>
                )}

                {/* Cancel Booking / Request Button */}
                {activeBooking.status !== 'BOARDED' &&
                  activeBooking.status !== 'REJECTED' &&
                  activeBooking.status !== 'CANCELLED' &&
                  activeBooking.status !== 'COMPLETED' && (
                  <button
                    onClick={() => handleCancelBooking(activeBooking.id)}
                    disabled={cancelling}
                    className="w-full py-2 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-red-400 font-medium text-xs transition-colors flex items-center justify-center gap-1.5"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{cancelling ? 'Cancelling...' : activeBooking.status === 'REQUESTED' ? 'Cancel Ride Request' : 'Cancel Booking'}</span>
                  </button>
                )}

                {/* QR Code Digital Pass */}
                {showQRModal && (activeBooking.status === 'ACCEPTED' || activeBooking.status === 'RESERVED' || activeBooking.status === 'BOARDED') && (
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-center space-y-2 animate-fadeIn">
                    <div className="mx-auto w-36 h-36 sm:w-40 sm:h-40 bg-white p-3 rounded-xl flex items-center justify-center shadow-inner">
                      <div className="w-full h-full border-4 border-slate-950 rounded bg-slate-950 p-2 text-white font-mono text-[9px] flex flex-col justify-between items-center text-center overflow-hidden">
                        <QrCode className="w-16 h-16 sm:w-20 sm:h-20 text-blue-400" />
                        <span className="text-[8px] text-slate-400 tracking-tighter truncate w-full">
                          TICKET #{activeBooking.id.slice(-8).toUpperCase()}
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Present this QR code to Driver upon entering shuttle <strong className="text-white">{activeBooking.vehicle?.vehicleNumber || 'Shuttle'}</strong>
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Column: Reservation Form & History */}
          <div className="lg:col-span-5 space-y-6">
            {/* Ride Booking Card */}
            <div className="p-4 sm:p-6 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-2xl space-y-5">
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
                <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                  <Bus className="w-4 h-4 text-blue-400 shrink-0" />
                  Reserve Shuttle Seats
                </h2>
                <span className="text-[11px] font-medium text-slate-400">
                  ₹10 / seat
                </span>
              </div>

              {error && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-red-950/60 border border-red-500/40 text-red-300 text-xs">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {successMsg && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-xs">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{successMsg}</span>
                </div>
              )}

              <form onSubmit={handleBookingSubmit} className="space-y-4">
                
                {/* Shuttle & Driver Selector */}
                {activeShuttles.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-300">
                      Select Shuttle / Driver
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-amber-400">
                        <Bus className="w-4 h-4" />
                      </div>
                      <select
                        id="shuttle-select"
                        value={selectedDriverVehicleId || activeShuttles[0]?.id}
                        onChange={(e) => setSelectedDriverVehicleId(e.target.value)}
                        className={`w-full pl-10 pr-8 py-3 rounded-2xl bg-slate-950 border ${
                          selectedShuttle && selectedShuttle.availableSeats < seatsBooked
                            ? 'border-amber-500 focus:border-amber-400'
                            : 'border-slate-800 focus:border-amber-500'
                        } focus:ring-1 focus:ring-amber-500 text-xs sm:text-sm text-slate-100 outline-none appearance-none transition-all cursor-pointer font-medium`}
                      >
                        {activeShuttles.map((shuttle) => (
                          <option key={shuttle.id} value={shuttle.id}>
                            {shuttle.vehicleNumber} ({shuttle.driver?.name || 'Driver'}) • {shuttle.availableSeats <= 0 ? 'FULL (0 seats)' : `${shuttle.availableSeats} seat(s) open`}
                          </option>
                        ))}
                      </select>
                      <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-slate-500">
                        <ChevronDown className="w-4 h-4" />
                      </div>
                    </div>

                    {/* Shuttle Full Notice & Fast Switch Option */}
                    {selectedShuttle && selectedShuttle.availableSeats < seatsBooked && (
                      <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs space-y-2 animate-fadeIn mt-2">
                        <div className="flex items-center gap-1.5 font-bold text-white">
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                          <span>This shuttle has reached capacity. Please select another available shuttle.</span>
                        </div>
                        {activeShuttles.some((s) => s.id !== selectedShuttle.id && s.availableSeats >= seatsBooked) ? (
                          <div className="pt-1 flex items-center gap-2 flex-wrap">
                            <span className="text-[11px] text-slate-300">Other available shuttles:</span>
                            {activeShuttles
                              .filter((s) => s.id !== selectedShuttle.id && s.availableSeats >= seatsBooked)
                              .map((other) => (
                                <button
                                  key={other.id}
                                  type="button"
                                  onClick={() => setSelectedDriverVehicleId(other.id)}
                                  className="px-2.5 py-1 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] transition-colors flex items-center gap-1 shadow-sm"
                                >
                                  <Bus className="w-3 h-3" />
                                  <span>Switch to {other.vehicleNumber} ({other.availableSeats} seats open)</span>
                                </button>
                              ))}
                          </div>
                        ) : (
                          <p className="text-[11px] text-amber-200/80">
                            All currently on-duty shuttles are at capacity. Please wait for rides to complete or retry with fewer seats.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Pickup Location Selector */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    Pickup Location
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-blue-400">
                      <MapPin className="w-4 h-4" />
                    </div>
                    <select
                      id="pickup-location-select"
                      value={pickupId}
                      onChange={(e) => setPickupId(e.target.value)}
                      className="w-full pl-10 pr-8 py-3 rounded-2xl bg-slate-950 border border-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-xs sm:text-sm text-slate-100 outline-none appearance-none transition-all cursor-pointer"
                      disabled={loadingLocations}
                    >
                      {locations.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name}
                        </option>
                      ))}
                    </select>
                    <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-slate-500">
                      <ChevronDown className="w-4 h-4" />
                    </div>
                  </div>
                </div>

                {/* Drop-off Location Selector */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    Drop-off Location
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-emerald-400">
                      <MapPin className="w-4 h-4" />
                    </div>
                    <select
                      id="drop-location-select"
                      value={dropId}
                      onChange={(e) => setDropId(e.target.value)}
                      className={`w-full pl-10 pr-8 py-3 rounded-2xl bg-slate-950 border ${
                        isSameLocation
                          ? 'border-red-500 focus:border-red-500 focus:ring-1 focus:ring-red-500'
                          : 'border-slate-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500'
                      } text-xs sm:text-sm text-slate-100 outline-none appearance-none transition-all cursor-pointer`}
                      disabled={loadingLocations}
                    >
                      {locations.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name}
                        </option>
                      ))}
                    </select>
                    <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-slate-500">
                      <ChevronDown className="w-4 h-4" />
                    </div>
                  </div>

                  {/* Dynamic Validation Alert */}
                  {isSameLocation && (
                    <p className="text-[11px] text-red-400 font-medium pt-1 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      Drop-off location cannot be identical to Pickup stop.
                    </p>
                  )}
                </div>

                {/* Seat Selector (Counter 1 to 3) */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    Number of Seats (Max 3)
                  </label>
                  <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-950 border border-slate-800">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                      <Users className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>Seats Booked:</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setSeatsBooked(Math.max(1, seatsBooked - 1))}
                        disabled={seatsBooked <= 1}
                        className="w-8 h-8 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-200 font-bold flex items-center justify-center disabled:opacity-30 transition-all"
                      >
                        -
                      </button>
                      <span className="w-6 text-center font-bold text-base text-amber-400 font-mono">
                        {seatsBooked}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSeatsBooked(Math.min(3, seatsBooked + 1))}
                        disabled={seatsBooked >= 3}
                        className="w-8 h-8 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-200 font-bold flex items-center justify-center disabled:opacity-30 transition-all"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>

                {/* Dynamic Fare Calculation Box */}
                <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800 flex items-center justify-between text-xs">
                  <span className="text-slate-400">Total Estimated Fare:</span>
                  <span className="text-base font-extrabold text-amber-400 font-mono">
                    ₹{totalFare} <span className="text-[10px] text-slate-400 font-normal">({seatsBooked} × ₹10)</span>
                  </span>
                </div>

                {/* MVP Payment Notice Banner */}
                <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <CreditCard className="w-4 h-4 text-amber-400 shrink-0" />
                    Payment Method: Cash or Driver UPI
                  </div>
                  <p className="text-[11px] text-amber-200/80 leading-relaxed">
                    Pay <strong className="text-amber-400 font-semibold">₹{totalFare}</strong> directly to Driver via Cash or UPI (GPay/PhonePe) upon arrival.
                  </p>
                </div>

                {/* No Driver Available Alert */}
                {activeShuttles.length === 0 && (
                  <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-amber-950/50 border border-amber-500/40 text-amber-200 text-xs animate-fadeIn">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold text-white">Sorry, no drivers are on duty right now. Please try again later.</p>
                      <p className="text-[11px] text-amber-300/80 leading-relaxed">
                        All campus shuttle drivers are currently off duty. Seat reservations will automatically open as soon as a driver comes on duty.
                      </p>
                    </div>
                  </div>
                )}

                {/* Submit Button */}
                <button
                  id="confirm-booking-btn"
                  type="submit"
                  disabled={
                    submitting ||
                    hasActiveBooking ||
                    isSameLocation ||
                    loadingLocations ||
                    activeShuttles.length === 0 ||
                    (selectedShuttle ? selectedShuttle.availableSeats < seatsBooked : false)
                  }
                  className="w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs sm:text-sm transition-all duration-200 shadow-xl shadow-indigo-950/50 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Reserving Seat...</span>
                    </>
                  ) : hasActiveBooking ? (
                    <>
                      <Bus className="w-4 h-4 opacity-60" />
                      <span>Active Booking in Progress</span>
                    </>
                  ) : activeShuttles.length === 0 ? (
                    <>
                      <Bus className="w-4 h-4 opacity-60" />
                      <span>Sorry, No Drivers on Duty Right Now</span>
                    </>
                  ) : selectedShuttle && selectedShuttle.availableSeats < seatsBooked ? (
                    <>
                      <Bus className="w-4 h-4 opacity-60" />
                      <span>Shuttle Full - Select Another Shuttle</span>
                    </>
                  ) : (
                    <>
                      <span>Reserve Shuttle Seats</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </>
                  )}
                </button>

              </form>
            </div>

            {/* Past Recent Bookings List */}
            {pastBookings.length > 0 && (
              <div className="p-4 sm:p-5 rounded-3xl bg-slate-900/60 border border-slate-800 space-y-3">
                <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                  Recent Booking History
                </h3>
                <div className="space-y-2">
                  {pastBookings.slice(0, 3).map((b) => (
                    <div
                      key={b.id}
                      className="p-3 rounded-2xl bg-slate-950 border border-slate-800/80 flex items-center justify-between gap-2 text-xs min-w-0"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-semibold text-slate-200 truncate">
                          {b.pickup.name} ➔ {b.drop.name}
                        </p>
                        <p className="text-[10px] text-slate-400 font-mono truncate">
                          {new Date(b.createdAt).toLocaleDateString()} • {b.seatsBooked} Seat(s)
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono font-bold text-amber-400">₹{b.fareAmount}</span>
                        <span className="block text-[10px] text-slate-400 capitalize">{b.status}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

        </div>

        {/* Camera QR Scanner Modal */}
        {showScannerModal && (
          <QrScanner
            expectedVehicleId={activeBooking?.vehicleId || ''}
            expectedVehicleNumber={activeBooking?.vehicle?.vehicleNumber}
            onScanSuccess={handleQrScanSuccess}
            onClose={() => setShowScannerModal(false)}
          />
        )}

      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-slate-800/80 bg-slate-950 py-4 px-4 text-center text-xs text-slate-400">
        <p>© {new Date().getFullYear()} Kalasalingam Academy Campus Shuttle Service</p>
      </footer>
    </div>
  )
}
