import prisma from "../config/prisma.js";

export const startRiderPresenceJob = () => {

    console.log("Rider presence monitoring started");

    setInterval(async () => {
        try {
            const cutoffTime = new Date(Date.now() - 60 * 1000);

            const result = await prisma.rider.updateMany({
                where: {
                    isOnline: true,
                    lastSeenAt: {
                        lt: cutoffTime
                    }
                },
                data: {
                    isOnline: false
                }
            });

            if (result.count > 0) {
                console.log(
                    `${result.count} inactive rider(s) marked offline`
                );
            }

        } catch (error) {
            console.error("Rider presence job error:", error);
        }

    }, 15000); // Check every 15 seconds
};