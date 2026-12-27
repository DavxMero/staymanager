import { Room } from '@/types'


export function mapDatabaseRoom(dbRoom: Room): Room {
  return {
    ...dbRoom,
    price: dbRoom.base_price ?? dbRoom.price ?? 0,
    status: dbRoom.status || 'available',
    amenities: dbRoom.amenities || [],
    images: Array.isArray(dbRoom.images) ? dbRoom.images : [],
  }
}


export function transformRoomsQuery(rooms: Room[]): Room[] {
  return rooms.map(mapDatabaseRoom)
}


export function formatCurrency(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || isNaN(amount)) {
    return 'Rp 0'
  }

  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount)
}
