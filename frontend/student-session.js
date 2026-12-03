(() => {
    let user;
    let token;
    try {
        user = JSON.parse(localStorage.getItem("user") || "null");
        token = localStorage.getItem("token") || localStorage.getItem("studentToken");
    } catch {
        return;
    }
    if (user?.role !== "student" || !token) return;

    const pageId = crypto.randomUUID();
    let active = true;
    let renewing = false;

    function presence(leaving) {
        return fetch("/api/auth/session-presence", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
            keepalive: leaving,
            body: JSON.stringify({ pageId, leaving })
        });
    }

    async function renew() {
        if (!active || renewing) return;
        renewing = true;
        try {
            const response = await presence(false);
            if (response.status === 401 || response.status === 403) {
                active = false;
                clearInterval(timer);
                if (location.pathname === "/login.html") return;
                if ((localStorage.getItem("token") || localStorage.getItem("studentToken")) !== token) return;
                for (const key of ["token", "studentToken", "user", "kcd_auth", "kcd_access"]) {
                    localStorage.removeItem(key);
                }
                if (["/dashboard.html", "/exam.html", "/payment.html", "/my-payments.html", "/exam-review.html"].includes(location.pathname)) {
                    location.replace("/login.html?redirect=" + encodeURIComponent(location.pathname + location.search));
                }
            }
        } catch {
            // Retry on the next heartbeat or when the tab becomes visible again.
        } finally {
            renewing = false;
        }
    }

    const timer = setInterval(renew, 25_000);
    addEventListener("pagehide", () => {
        if (!active) return;
        active = false;
        presence(true).catch(() => {});
    });
    addEventListener("pageshow", event => {
        if (!event.persisted) return;
        active = true;
        renew();
    });
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) renew();
    });
    renew();
})();

