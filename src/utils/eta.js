// Calculate distance between two geographical coordinates
const calculateDistance = (lat1, lng1, lat2, lng2) => {
    const earthRadius = 6371; // Earth's radius in kilometers

    const toRadians = (degrees) => degrees * (Math.PI / 180);

    const dLat = toRadians(lat2 - lat1);
    const dLng = toRadians(lng2 - lng1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadians(lat1)) *
        Math.cos(toRadians(lat2)) *
        Math.sin(dLng / 2) ** 2;

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return earthRadius * c;
};

// Calculate estimated delivery time
export const calculateETA = (riderLat, riderLng, customerLat, customerLng) => {
    if (
        riderLat == null ||
        riderLng == null ||
        customerLat == null ||
        customerLng == null
    ) {
        return null;
    }

    const distance = calculateDistance(
        riderLat,
        riderLng,
        customerLat,
        customerLng
    );

    // Assumed average delivery speed: 20 km/hour
    const averageSpeed = 20;

    // Convert distance into minutes
    const travelMinutes = (distance / averageSpeed) * 60;

    // Add 5 minutes as a traffic and handling buffer
    const etaMinutes = Math.ceil(travelMinutes + 5);

    return {
        distanceKm: Number(distance.toFixed(2)),
        etaMinutes,
        estimatedArrivalAt: new Date(Date.now() + etaMinutes * 60 * 1000)
    };
};