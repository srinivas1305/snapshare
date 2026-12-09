"""Tests for occasion group invite links, name-based join requests, and group gallery/scan."""

from datetime import UTC, datetime, timedelta

from tests.conftest import (
    make_facenet_vector,
    make_test_image_bytes,
    register_and_auth_headers,
)


def test_occasion_group_invites_requests_by_name_and_member_scan(client) -> None:
    owner_headers, _ = register_and_auth_headers(client, "Studio Host", "host@snap.io")
    editor_headers, _ = register_and_auth_headers(client, "Second Shooter", "editor@snap.io")
    riya_headers, riya_user = register_and_auth_headers(client, "Riya Sharma", "riya@guest.io")
    kabir_headers, _ = register_and_auth_headers(client, "Kabir Mehta", "kabir@guest.io")

    # Owner creates an active occasion
    occ = client.post(
        "/api/v1/occasions",
        headers=owner_headers,
        json={
            "name": "Meera & Dev Reception",
            "date": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
            "durationDays": 5,
        },
    ).json()
    occ_id = occ["id"]
    code = occ["accessCode"]
    invite_code = occ["groupInviteCode"]
    assert invite_code and invite_code != code

    # Accept editor collaborator to verify owner-only group review rules
    collab = client.post(
        f"/api/v1/occasions/{occ_id}/collaborators",
        headers=owner_headers,
        json={"email": "editor@snap.io", "role": "EDITOR"},
    ).json()
    assert (
        client.patch(
            f"/api/v1/collaborations/{collab['id']}",
            headers=editor_headers,
            json={"action": "accept"},
        ).status_code
        == 200
    )

    # Owner uploads 2 photos: p_riya (has face vector) and p_scenery (0 faces)
    up = client.post(
        f"/api/v1/occasions/{occ_id}/photos",
        headers=owner_headers,
        files=[
            ("files", ("riya.jpg", make_test_image_bytes(600, 400), "image/jpeg")),
            ("files", ("decor.jpg", make_test_image_bytes(600, 400), "image/jpeg")),
        ],
    )
    assert up.status_code == 201
    uploaded = {item["fileName"]: item["id"] for item in up.json()["uploaded"]}
    p_riya = uploaded["riya.jpg"]
    p_scenery = uploaded["decor.jpg"]

    riya_vec = make_facenet_vector(seed=11)
    assert (
        client.post(
            f"/api/v1/photos/{p_riya}/faces",
            headers=owner_headers,
            json={
                "faces": [{"descriptor": riya_vec, "x": 0.2, "y": 0.2, "width": 0.2, "height": 0.2}]
            },
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/photos/{p_scenery}/faces",
            headers=owner_headers,
            json={"faces": []},
        ).status_code
        == 200
    )

    # Anonymous guest can preview the invite before creating an account
    anon_preview = client.get(f"/api/v1/groups/invite/{invite_code}")
    assert anon_preview.status_code == 200
    assert anon_preview.json()["name"] == "Meera & Dev Reception"
    assert anon_preview.json()["myMembership"] is None

    # Riya and Kabir send join requests after creating accounts
    riya_req = client.post(
        f"/api/v1/groups/invite/{invite_code}/request",
        headers=riya_headers,
        json={"name": "Riya Sharma (College Group)", "note": "Seated at table 4"},
    )
    assert riya_req.status_code == 201
    assert riya_req.json()["status"] == "PENDING"
    riya_member_id = riya_req.json()["id"]

    kabir_req = client.post(
        f"/api/v1/groups/invite/{invite_code}/request",
        headers=kabir_headers,
        json={"name": "Kabir Mehta"},
    )
    assert kabir_req.status_code == 201
    kabir_member_id = kabir_req.json()["id"]

    # Before approval, guests cannot access group photos or individual serve URLs
    assert client.get(f"/api/v1/groups/{occ_id}/gallery", headers=riya_headers).status_code == 403
    assert client.get(f"/api/v1/photos/{p_scenery}/serve", headers=riya_headers).status_code == 403
    assert client.get(f"/api/v1/occasions/{occ_id}", headers=riya_headers).status_code == 403

    # Owner sees pending count and can filter requests by name
    owner_occ = client.get(f"/api/v1/occasions/{occ_id}", headers=owner_headers).json()
    assert owner_occ["pendingGroupRequestCount"] == 2

    filtered = client.get(
        f"/api/v1/occasions/{occ_id}/group?search=Riya",
        headers=owner_headers,
    )
    assert filtered.status_code == 200
    assert [m["requestedName"] for m in filtered.json()["members"]] == [
        "Riya Sharma (College Group)"
    ]
    assert filtered.json()["pendingCount"] == 2

    # Collaborator (EDITOR) cannot manage or approve group requests
    assert (
        client.get(f"/api/v1/occasions/{occ_id}/group", headers=editor_headers).status_code == 403
    )
    assert (
        client.patch(
            f"/api/v1/occasions/{occ_id}/group/requests/{riya_member_id}",
            headers=editor_headers,
            json={"action": "approve"},
        ).status_code
        == 403
    )

    # Owner approves Riya and declines Kabir
    assert (
        client.patch(
            f"/api/v1/occasions/{occ_id}/group/requests/{riya_member_id}",
            headers=owner_headers,
            json={"action": "approve"},
        ).json()["status"]
        == "APPROVED"
    )
    assert (
        client.patch(
            f"/api/v1/occasions/{occ_id}/group/requests/{kabir_member_id}",
            headers=owner_headers,
            json={"action": "decline"},
        ).json()["status"]
        == "DECLINED"
    )

    # Approved guest sees joined group in /groups/mine & can view ALL photos in group gallery
    mine = client.get("/api/v1/groups/mine", headers=riya_headers)
    assert mine.status_code == 200
    assert len(mine.json()) == 1
    assert mine.json()[0]["status"] == "APPROVED"

    group_gallery = client.get(f"/api/v1/groups/{occ_id}/gallery", headers=riya_headers)
    assert group_gallery.status_code == 200
    body = group_gallery.json()
    assert body["membership"]["userId"] == riya_user["user"]["id"]
    assert len(body["photos"]) == 2
    group_token = body["mediaToken"]

    # Riya can view any photo (including scenery) & download/deliver as group member
    assert client.get(f"/api/v1/photos/{p_scenery}/serve?token={group_token}").status_code == 200
    assert (
        client.post(
            f"/api/v1/gallery/{code}/download",
            headers=riya_headers,
            json={"photoIds": [p_riya, p_scenery]},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/gallery/{code}/deliver",
            headers=riya_headers,
            json={
                "channel": "WHATSAPP",
                "recipientPhone": "+919876543210",
                "photoIds": [p_riya, p_scenery],
            },
        ).status_code
        == 201
    )

    # Riya can ALSO scan her face vector to search for only her individual photos
    scan = client.post(
        "/api/v1/face/match",
        json={"accessCode": code, "descriptor": riya_vec, "sensitivity": "balanced"},
    )
    assert scan.status_code == 200
    assert [m["id"] for m in scan.json()["matches"]] == [p_riya]

    # Riya still cannot perform studio mutations
    assert client.delete(f"/api/v1/photos/{p_scenery}", headers=riya_headers).status_code == 403

    # Declined guest remains blocked
    assert client.get(f"/api/v1/groups/{occ_id}/gallery", headers=kabir_headers).status_code == 403

    # Owner rotates invite link -> old invite invalid, new invite works
    rotated = client.post(
        f"/api/v1/occasions/{occ_id}/group/rotate",
        headers=owner_headers,
    ).json()
    assert rotated["inviteCode"] != invite_code
    assert client.get(f"/api/v1/groups/invite/{invite_code}").status_code == 404
    assert client.get(f"/api/v1/groups/invite/{rotated['inviteCode']}").status_code == 200

    # Owner removes Riya -> access revoked immediately
    assert (
        client.delete(
            f"/api/v1/occasions/{occ_id}/group/members/{riya_member_id}",
            headers=owner_headers,
        ).status_code
        == 200
    )
    assert client.get(f"/api/v1/groups/{occ_id}/gallery", headers=riya_headers).status_code == 403
    assert client.get(f"/api/v1/photos/{p_scenery}/serve?token={group_token}").status_code == 403


def test_occasion_planned_time_and_group_notifications(
    client, db_session_factory, monkeypatch
) -> None:
    from app.core.config import get_settings
    from app.domains.groups.notifications import dispatch_due_notifications

    owner_headers, _ = register_and_auth_headers(client, "Host Planner", "planner@snap.io")
    editor_headers, _ = register_and_auth_headers(client, "Helper Shooter", "helper@snap.io")
    riya_headers, _ = register_and_auth_headers(client, "Riya Kapoor", "riya.k@guest.io")
    kabir_headers, _ = register_and_auth_headers(client, "Kabir Bose", "kabir.b@guest.io")

    # Planned event at 18:30 on Dec 15 with same-day notification scheduled at 09:00
    occ_date = datetime(2026, 12, 15, 18, 30, 0, tzinfo=UTC)
    notify_at = datetime(2026, 12, 15, 9, 0, 0, tzinfo=UTC)

    created = client.post(
        "/api/v1/occasions",
        headers=owner_headers,
        json={
            "name": "Mehendi Evening",
            "date": occ_date.isoformat(),
            "durationDays": 3,
            "notificationAt": notify_at.isoformat(),
            "notificationMessage": "Welcome! Today's Mehendi kicks off at 6:30 PM.",
        },
    )
    assert created.status_code == 201, created.text
    occ = created.json()
    occ_id = occ["id"]
    invite_code = occ["groupInviteCode"]
    assert occ["notificationAt"] == "2026-12-15T09:00:00Z"
    assert occ["notificationSentAt"] is None

    # Invite editor to verify owner-only schedule/notify permissions
    collab = client.post(
        f"/api/v1/occasions/{occ_id}/collaborators",
        headers=owner_headers,
        json={"email": "helper@snap.io", "role": "EDITOR"},
    ).json()
    assert (
        client.patch(
            f"/api/v1/collaborations/{collab['id']}",
            headers=editor_headers,
            json={"action": "accept"},
        ).status_code
        == 200
    )

    # Guests send requests: approve Riya, leave Kabir PENDING
    r_req = client.post(
        f"/api/v1/groups/invite/{invite_code}/request",
        headers=riya_headers,
        json={"name": "Riya Kapoor"},
    ).json()
    client.post(
        f"/api/v1/groups/invite/{invite_code}/request",
        headers=kabir_headers,
        json={"name": "Kabir Bose"},
    )
    assert (
        client.patch(
            f"/api/v1/occasions/{occ_id}/group/requests/{r_req['id']}",
            headers=owner_headers,
            json={"action": "approve"},
        ).status_code
        == 200
    )

    # Before trigger time arrives -> scheduler dispatches nothing
    with db_session_factory() as db:
        assert (
            dispatch_due_notifications(
                db,
                base_url="https://snapshare-v2-web.vercel.app",
                now=datetime(2026, 12, 15, 8, 55, 0, tzinfo=UTC),
            )
            == 0
        )

    # At trigger time (09:00 UTC) -> scheduler notifies approved group members once
    with db_session_factory() as db:
        assert (
            dispatch_due_notifications(
                db,
                base_url="https://snapshare-v2-web.vercel.app",
                now=datetime(2026, 12, 15, 9, 0, 0, tzinfo=UTC),
            )
            == 1
        )
        # Re-running does not double-notify
        assert (
            dispatch_due_notifications(
                db,
                base_url="https://snapshare-v2-web.vercel.app",
                now=datetime(2026, 12, 15, 9, 5, 0, tzinfo=UTC),
            )
            == 0
        )

    occ_after = client.get(f"/api/v1/occasions/{occ_id}", headers=owner_headers).json()
    assert occ_after["notificationSentAt"] is not None

    # Riya receives scheduled reminder; pending guest Kabir does not
    riya_notifs = client.get("/api/v1/notifications", headers=riya_headers).json()
    assert riya_notifs["unreadCount"] == 1
    assert riya_notifs["notifications"][0]["triggerType"] == "SCHEDULED"
    assert (
        riya_notifs["notifications"][0]["message"]
        == "Welcome! Today's Mehendi kicks off at 6:30 PM."
    )
    assert riya_notifs["notifications"][0]["targetUrl"] == f"/groups/{occ_id}"

    kabir_notifs = client.get("/api/v1/notifications", headers=kabir_headers).json()
    assert kabir_notifs["unreadCount"] == 0
    assert kabir_notifs["notifications"] == []

    # Collaborator (EDITOR) cannot reschedule or manually trigger group notifications
    assert (
        client.patch(
            f"/api/v1/occasions/{occ_id}",
            headers=editor_headers,
            json={"notificationAt": "2026-12-15T10:00:00Z"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/occasions/{occ_id}/group/notify",
            headers=editor_headers,
            json={"message": "Sneaky"},
        ).status_code
        == 403
    )

    # Owner rescheduling notificationAt clears previous notificationSentAt cleanly
    resched = client.patch(
        f"/api/v1/occasions/{occ_id}",
        headers=owner_headers,
        json={"notificationAt": "2026-12-15T14:00:00Z"},
    )
    assert resched.status_code == 200
    assert resched.json()["notificationSentAt"] is None
    assert resched.json()["notificationAt"] == "2026-12-15T14:00:00Z"

    # Owner manually triggers an immediate notification (with Resend mocked)
    class FakeResp:
        status_code = 200

    monkeypatch.setenv("RESEND_API_KEY", "re_test_key")
    get_settings.cache_clear()
    email_calls: list[dict] = []

    def fake_post(url: str, **kwargs):
        email_calls.append({"url": url, "json": kwargs.get("json")})
        return FakeResp()

    monkeypatch.setattr("app.domains.groups.notifications.httpx.post", fake_post)
    try:
        manual = client.post(
            f"/api/v1/occasions/{occ_id}/group/notify",
            headers=owner_headers,
            json={"message": "Live photos just dropped — scan your selfie!"},
        )
        assert manual.status_code == 200
        m_body = manual.json()
        assert m_body["sentCount"] == 1
        assert m_body["emailSentCount"] == 1
        assert m_body["notifiedNames"] == ["Riya Kapoor"]
        assert len(email_calls) == 1
        assert email_calls[0]["json"]["to"] == ["riya.k@guest.io"]
    finally:
        get_settings.cache_clear()

    # Riya marks one notification read, then marks all read
    notifs_v2 = client.get("/api/v1/notifications", headers=riya_headers).json()
    assert notifs_v2["unreadCount"] == 2
    first_id = notifs_v2["notifications"][0]["id"]
    assert notifs_v2["notifications"][0]["emailSent"] is True

    read_one = client.patch(f"/api/v1/notifications/{first_id}/read", headers=riya_headers)
    assert read_one.status_code == 200
    assert read_one.json()["readAt"] is not None
    assert client.get("/api/v1/notifications", headers=riya_headers).json()["unreadCount"] == 1

    read_all = client.post("/api/v1/notifications/read-all", headers=riya_headers)
    assert read_all.status_code == 200
    assert read_all.json()["markedRead"] == 1
    assert client.get("/api/v1/notifications", headers=riya_headers).json()["unreadCount"] == 0
