import { io } from "socket.io-client";

const socket = io("http://localhost:5000", {
    auth: {
        token: "CUSTOMER_JWT_TOKEN"
    }
});
socket.emit(
    "order:join",
    {
        orderId: "ORDER_UUID"
    },
    (response) => {
        console.log(response);
    }
);
socket.on("order:status_updated", (data) => {
    console.log("Order status:", data.status);
});
socket.on("rider:location_updated", (data) => {
    console.log("Rider location:", data.location);

    console.log("Distance:", data.distanceKm);

    console.log("ETA:", data.etaMinutes);

    console.log("Estimated arrival:", data.estimatedArrivalAt);
});
socket.disconnect();