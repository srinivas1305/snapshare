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
    person_albums = [a for a in body["smartAlbums"] if a["type"] == "PERSON"]
    assert len(person_albums) == 1
    assert person_albums[0]["photoIds"] == [p_riya]
    assert person_albums[0]["faceBox"] == {"x": 0.2, "y": 0.2, "width": 0.2, "height": 0.2}
    assert p_riya in person_albums[0]["faceBoxesByPhoto"]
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
    assert scan.json()["matches"][0]["matchedFace"] == {
        "x": 0.2,
        "y": 0.2,
        "width": 0.2,
        "height": 0.2,
    }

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


def test_group_chat_and_photo_emoji_reactions(client) -> None:
    owner_headers, _ = register_and_auth_headers(client, "Host Planner", "host.chat@snap.io")
    editor_headers, _ = register_and_auth_headers(client, "Second Shooter", "editor.chat@snap.io")
    riya_headers, _ = register_and_auth_headers(client, "Riya Sharma", "riya.chat@guest.io")
    arjun_headers, _ = register_and_auth_headers(client, "Arjun Nair", "arjun.chat@guest.io")
    kabir_headers, _ = register_and_auth_headers(client, "Kabir Mehta", "kabir.chat@guest.io")
    outsider_headers, _ = register_and_auth_headers(client, "Outsider User", "outsider@snap.io")

    occ = client.post(
        "/api/v1/occasions",
        headers=owner_headers,
        json={
            "name": "Ananya & Rohan Wedding",
            "date": (datetime.now(UTC) + timedelta(days=2)).isoformat(),
            "durationDays": 7,
        },
    ).json()
    occ_id = occ["id"]
    code = occ["accessCode"]
    invite_code = occ["groupInviteCode"]

    collab = client.post(
        f"/api/v1/occasions/{occ_id}/collaborators",
        headers=owner_headers,
        json={"email": "editor.chat@snap.io", "role": "EDITOR"},
    ).json()
    assert (
        client.patch(
            f"/api/v1/collaborations/{collab['id']}",
            headers=editor_headers,
            json={"action": "accept"},
        ).status_code
        == 200
    )

    up = client.post(
        f"/api/v1/occasions/{occ_id}/photos",
        headers=owner_headers,
        files=[
            ("files", ("portrait.jpg", make_test_image_bytes(600, 400), "image/jpeg")),
            ("files", ("decor.jpg", make_test_image_bytes(600, 400), "image/jpeg")),
        ],
    ).json()
    photos_by_name = {p["fileName"]: p["id"] for p in up["uploaded"]}
    p_portrait = photos_by_name["portrait.jpg"]
    p_decor = photos_by_name["decor.jpg"]

    face_vec = make_facenet_vector(seed=21)
    assert (
        client.post(
            f"/api/v1/photos/{p_portrait}/faces",
            headers=owner_headers,
            json={
                "faces": [{"descriptor": face_vec, "x": 0.2, "y": 0.2, "width": 0.2, "height": 0.2}]
            },
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/photos/{p_decor}/faces",
            headers=owner_headers,
            json={"faces": []},
        ).status_code
        == 200
    )

    # Approve Riya and Arjun, leave Kabir pending
    riya_req = client.post(
        f"/api/v1/groups/invite/{invite_code}/request",
        headers=riya_headers,
        json={"name": "Riya (College)"},
    ).json()
    arjun_req = client.post(
        f"/api/v1/groups/invite/{invite_code}/request",
        headers=arjun_headers,
        json={"name": "Arjun Nair"},
    ).json()
    client.post(
        f"/api/v1/groups/invite/{invite_code}/request",
        headers=kabir_headers,
        json={"name": "Kabir Pending"},
    )
    assert (
        client.patch(
            f"/api/v1/occasions/{occ_id}/group/requests/{riya_req['id']}",
            headers=owner_headers,
            json={"action": "approve"},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/v1/occasions/{occ_id}/group/requests/{arjun_req['id']}",
            headers=owner_headers,
            json={"action": "approve"},
        ).status_code
        == 200
    )

    # Non-members (pending/outsider) cannot read or post in group chat
    assert client.get(f"/api/v1/groups/{occ_id}/messages", headers=kabir_headers).status_code == 403
    assert (
        client.post(
            f"/api/v1/groups/{occ_id}/messages",
            headers=outsider_headers,
            json={"body": "Hello?"},
        ).status_code
        == 403
    )

    # Whitespace-only message is rejected cleanly
    assert (
        client.post(
            f"/api/v1/groups/{occ_id}/messages",
            headers=owner_headers,
            json={"body": "   "},
        ).status_code
        == 400
    )

    # Host, collaborator, and approved member post in group chat
    m_host = client.post(
        f"/api/v1/groups/{occ_id}/messages",
        headers=owner_headers,
        json={"body": "Welcome everyone to the wedding group!"},
    )
    assert m_host.status_code == 201
    assert m_host.json()["senderRole"] == "HOST"
    assert m_host.json()["isMine"] is True

    m_editor = client.post(
        f"/api/v1/groups/{occ_id}/messages",
        headers=editor_headers,
        json={"body": "Fresh reception photos are uploading now."},
    )
    assert m_editor.status_code == 201
    assert m_editor.json()["senderRole"] == "TEAM"

    m_riya = client.post(
        f"/api/v1/groups/{occ_id}/messages",
        headers=riya_headers,
        json={"body": "Love the stage decor shot!"},
    )
    assert m_riya.status_code == 201
    assert m_riya.json()["senderRole"] == "MEMBER"
    assert m_riya.json()["senderName"] == "Riya (College)"

    # Group chat list & incremental ?since= check
    thread = client.get(f"/api/v1/groups/{occ_id}/messages", headers=arjun_headers)
    assert thread.status_code == 200
    thread_body = thread.json()
    assert thread_body["participantCount"] == 4
    assert len(thread_body["messages"]) == 3
    assert [m["senderRole"] for m in thread_body["messages"]] == ["HOST", "TEAM", "MEMBER"]

    since_res = client.get(
        f"/api/v1/groups/{occ_id}/messages",
        params={"since": m_host.json()["createdAt"]},
        headers=arjun_headers,
    )
    assert since_res.status_code == 200
    assert len(since_res.json()["messages"]) == 2

    # Message deletion permissions: Riya cannot delete Host's message, Host can moderate
    assert (
        client.delete(
            f"/api/v1/groups/{occ_id}/messages/{m_host.json()['id']}",
            headers=riya_headers,
        ).status_code
        == 403
    )
    assert (
        client.delete(
            f"/api/v1/groups/{occ_id}/messages/{m_riya.json()['id']}",
            headers=riya_headers,
        ).status_code
        == 200
    )
    assert (
        client.delete(
            f"/api/v1/groups/{occ_id}/messages/{m_editor.json()['id']}",
            headers=owner_headers,
        ).status_code
        == 200
    )
    remaining_thread = client.get(f"/api/v1/groups/{occ_id}/messages", headers=owner_headers).json()
    assert [m["id"] for m in remaining_thread["messages"]] == [m_host.json()["id"]]

    # Photo reactions: unauthorized users cannot react
    assert (
        client.post(
            f"/api/v1/photos/{p_decor}/reactions",
            headers=kabir_headers,
            json={"emoji": "❤️"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/photos/{p_decor}/reactions",
            json={"emoji": "❤️"},
        ).status_code
        == 403
    )

    # Unsupported emoji rejected cleanly
    assert (
        client.post(
            f"/api/v1/photos/{p_decor}/reactions",
            headers=riya_headers,
            json={"emoji": "unsupported"},
        ).status_code
        == 400
    )

    # Approved member & owner toggle likes & emojis on gallery photo
    r1 = client.post(
        f"/api/v1/photos/{p_decor}/reactions",
        headers=riya_headers,
        json={"emoji": "❤️"},
    )
    assert r1.status_code == 200
    assert r1.json()["added"] is True
    assert r1.json()["summary"]["totalCount"] == 1

    r2 = client.post(
        f"/api/v1/photos/{p_decor}/reactions",
        headers=riya_headers,
        json={"emoji": "🔥"},
    )
    assert r2.status_code == 200
    assert r2.json()["summary"]["totalCount"] == 2

    r3 = client.post(
        f"/api/v1/photos/{p_decor}/reactions",
        headers=owner_headers,
        json={"emoji": "❤️"},
    )
    assert r3.status_code == 200
    assert r3.json()["summary"]["totalCount"] == 3
    counts_owner = {item["emoji"]: item for item in r3.json()["summary"]["counts"]}
    assert counts_owner["❤️"]["count"] == 2
    assert counts_owner["❤️"]["reacted"] is True
    assert counts_owner["🔥"]["count"] == 1
    assert counts_owner["🔥"]["reacted"] is False

    # Toggling same emoji again as Riya removes only Riya's 🔥 reaction
    r4 = client.post(
        f"/api/v1/photos/{p_decor}/reactions",
        headers=riya_headers,
        json={"emoji": "🔥"},
    )
    assert r4.status_code == 200
    assert r4.json()["added"] is False
    assert r4.json()["summary"]["totalCount"] == 2

    # Anonymous guest using selfie matchToken & X-Visitor-Id can react ONLY on matched photo
    guest_visitor_headers = {"X-Visitor-Id": "guestvisitor9999"}
    scan = client.post(
        "/api/v1/face/match",
        headers=guest_visitor_headers,
        json={"accessCode": code, "descriptor": face_vec, "sensitivity": "balanced"},
    )
    assert scan.status_code == 200
    match_token = scan.json()["matchToken"]

    guest_like = client.post(
        f"/api/v1/photos/{p_portrait}/reactions",
        headers=guest_visitor_headers,
        json={"emoji": "👍", "token": match_token},
    )
    assert guest_like.status_code == 200
    assert guest_like.json()["added"] is True
    assert guest_like.json()["summary"]["counts"] == [{"emoji": "👍", "count": 1, "reacted": True}]

    # Guest matchToken cannot react to an unmatched photo (decor.jpg)
    assert (
        client.post(
            f"/api/v1/photos/{p_decor}/reactions",
            headers=guest_visitor_headers,
            json={"emoji": "👍", "token": match_token},
        ).status_code
        == 403
    )

    # Reaction summaries appear across Group Gallery, Studio Photos, and re-matched Guest Scan
    group_gal = client.get(f"/api/v1/groups/{occ_id}/gallery", headers=riya_headers).json()
    assert group_gal["messageCount"] == 1
    gal_by_id = {p["id"]: p for p in group_gal["photos"]}
    assert gal_by_id[p_decor]["reactionSummary"]["counts"][0] == {
        "emoji": "❤️",
        "count": 2,
        "reacted": True,
    }

    studio_photos = client.get(f"/api/v1/occasions/{occ_id}/photos", headers=owner_headers).json()
    studio_by_id = {p["id"]: p for p in studio_photos["photos"]}
    assert studio_by_id[p_portrait]["reactionSummary"]["counts"][0] == {
        "emoji": "👍",
        "count": 1,
        "reacted": False,
    }

    rescan = client.post(
        "/api/v1/face/match",
        headers=guest_visitor_headers,
        json={"accessCode": code, "descriptor": face_vec, "sensitivity": "balanced"},
    ).json()
    assert rescan["matches"][0]["reactionSummary"]["counts"][0] == {
        "emoji": "👍",
        "count": 1,
        "reacted": True,
    }


def test_chat_message_notifications_mute_and_host_photo_like_notifications(client) -> None:
    owner_headers, _ = register_and_auth_headers(client, "Host Priya", "priya.host@snap.io")
    editor_headers, _ = register_and_auth_headers(client, "Second Cam", "cam.team@snap.io")
    riya_headers, _ = register_and_auth_headers(client, "Riya Kapoor", "riya.n@guest.io")
    arjun_headers, _ = register_and_auth_headers(client, "Arjun Mehta", "arjun.n@guest.io")
    kabir_headers, _ = register_and_auth_headers(client, "Kabir Pending", "kabir.n@guest.io")

    occ = client.post(
        "/api/v1/occasions",
        headers=owner_headers,
        json={
            "name": "Sangeet Gala",
            "date": (datetime.now(UTC) + timedelta(days=2)).isoformat(),
            "durationDays": 7,
        },
    ).json()
    occ_id = occ["id"]
    invite_code = occ["groupInviteCode"]

    collab = client.post(
        f"/api/v1/occasions/{occ_id}/collaborators",
        headers=owner_headers,
        json={"email": "cam.team@snap.io", "role": "EDITOR"},
    ).json()
    assert (
        client.patch(
            f"/api/v1/collaborations/{collab['id']}",
            headers=editor_headers,
            json={"action": "accept"},
        ).status_code
        == 200
    )

    up = client.post(
        f"/api/v1/occasions/{occ_id}/photos",
        headers=owner_headers,
        files=[("files", ("stage.jpg", make_test_image_bytes(600, 400), "image/jpeg"))],
    ).json()
    p_stage = up["uploaded"][0]["id"]

    # Approve Riya & Arjun; leave Kabir PENDING
    riya_req = client.post(
        f"/api/v1/groups/invite/{invite_code}/request",
        headers=riya_headers,
        json={"name": "Riya"},
    ).json()
    arjun_req = client.post(
        f"/api/v1/groups/invite/{invite_code}/request",
        headers=arjun_headers,
        json={"name": "Arjun"},
    ).json()
    client.post(
        f"/api/v1/groups/invite/{invite_code}/request",
        headers=kabir_headers,
        json={"name": "Kabir"},
    )
    assert (
        client.patch(
            f"/api/v1/occasions/{occ_id}/group/requests/{riya_req['id']}",
            headers=owner_headers,
            json={"action": "approve"},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/v1/occasions/{occ_id}/group/requests/{arjun_req['id']}",
            headers=owner_headers,
            json={"action": "approve"},
        ).status_code
        == 200
    )

    # 1. Riya sends a chat message -> Arjun, Host, and Editor get notifications
    assert (
        client.post(
            f"/api/v1/groups/{occ_id}/messages",
            headers=riya_headers,
            json={"body": "Anyone reaching the venue early?"},
        ).status_code
        == 201
    )

    arjun_notifs = client.get("/api/v1/notifications", headers=arjun_headers).json()
    assert arjun_notifs["unreadCount"] == 1
    assert arjun_notifs["notifications"][0]["triggerType"] == "CHAT_MESSAGE"
    assert arjun_notifs["notifications"][0]["targetUrl"] == f"/groups/{occ_id}?tab=chat"
    assert "Riya: Anyone reaching the venue early?" in arjun_notifs["notifications"][0]["message"]

    host_notifs = client.get("/api/v1/notifications", headers=owner_headers).json()
    assert host_notifs["unreadCount"] == 1
    assert host_notifs["notifications"][0]["triggerType"] == "CHAT_MESSAGE"
    assert host_notifs["notifications"][0]["targetUrl"] == f"/occasions/{occ_id}?tab=group"

    editor_notifs = client.get("/api/v1/notifications", headers=editor_headers).json()
    assert editor_notifs["unreadCount"] == 1

    # Sender and pending guest do not receive chat notification
    assert client.get("/api/v1/notifications", headers=riya_headers).json()["unreadCount"] == 0
    assert client.get("/api/v1/notifications", headers=kabir_headers).json()["unreadCount"] == 0

    # 2. Arjun mutes notifications for this occasion
    mute_res = client.put(
        f"/api/v1/groups/{occ_id}/notifications/preference",
        headers=arjun_headers,
        json={"muted": True},
    )
    assert mute_res.status_code == 200
    assert mute_res.json()["muted"] is True
    assert (
        client.get(f"/api/v1/groups/{occ_id}/messages", headers=arjun_headers).json()[
            "notificationsMuted"
        ]
        is True
    )

    # Host posts a message -> Riya receives notification, muted Arjun does NOT
    assert (
        client.post(
            f"/api/v1/groups/{occ_id}/messages",
            headers=owner_headers,
            json={"body": "Doors open at 6 PM sharp!"},
        ).status_code
        == 201
    )
    assert client.get("/api/v1/notifications", headers=riya_headers).json()["unreadCount"] == 1
    arjun_after_mute = client.get("/api/v1/notifications", headers=arjun_headers).json()
    assert arjun_after_mute["unreadCount"] == 1
    assert arjun_after_mute["notifications"][0]["occasionMuted"] is True

    # Arjun unmutes -> future chat messages resume notifying him
    assert (
        client.put(
            f"/api/v1/groups/{occ_id}/notifications/preference",
            headers=arjun_headers,
            json={"muted": False},
        ).json()["muted"]
        is False
    )
    assert (
        client.post(
            f"/api/v1/groups/{occ_id}/messages",
            headers=riya_headers,
            json={"body": "See you all inside!"},
        ).status_code
        == 201
    )
    assert client.get("/api/v1/notifications", headers=arjun_headers).json()["unreadCount"] == 2

    # 3. Photo likes -> host receives notifications with recent liker & total people count
    assert (
        client.post(
            f"/api/v1/photos/{p_stage}/reactions",
            headers=riya_headers,
            json={"emoji": "❤️"},
        ).status_code
        == 200
    )
    host_after_like1 = client.get("/api/v1/notifications", headers=owner_headers).json()
    like_notif_1 = host_after_like1["notifications"][0]
    assert like_notif_1["triggerType"] == "PHOTO_LIKE"
    assert "Riya" in like_notif_1["message"]
    assert "stage.jpg" in like_notif_1["message"]
    assert "1 person liked this picture" in like_notif_1["message"]
    assert like_notif_1["targetUrl"] == f"/occasions/{occ_id}?photo={p_stage}"

    assert (
        client.post(
            f"/api/v1/photos/{p_stage}/reactions",
            headers=arjun_headers,
            json={"emoji": "👍"},
        ).status_code
        == 200
    )
    host_after_like2 = client.get("/api/v1/notifications", headers=owner_headers).json()
    like_notif_2 = host_after_like2["notifications"][0]
    assert "Arjun" in like_notif_2["message"]
    assert "2 people liked this picture" in like_notif_2["message"]

    # Host liking their own photo updates visible likes without notifying host of self
    prev_host_unread = host_after_like2["unreadCount"]
    assert (
        client.post(
            f"/api/v1/photos/{p_stage}/reactions",
            headers=owner_headers,
            json={"emoji": "❤️"},
        ).status_code
        == 200
    )
    assert (
        client.get("/api/v1/notifications", headers=owner_headers).json()["unreadCount"]
        == prev_host_unread
    )

    # Everyone (group member & host) sees peopleCount + all reactor names
    member_view = client.get(f"/api/v1/groups/{occ_id}/gallery", headers=riya_headers).json()
    summary_member = member_view["photos"][0]["reactionSummary"]
    assert summary_member["peopleCount"] == 3
    assert summary_member["likePeopleCount"] == 3
    assert {r["name"] for r in summary_member["reactors"]} == {"Host Priya", "Arjun", "Riya"}

    host_view = client.get(f"/api/v1/occasions/{occ_id}/photos", headers=owner_headers).json()
    summary_host = host_view["photos"][0]["reactionSummary"]
    assert summary_host["peopleCount"] == 3
    assert {r["name"] for r in summary_host["reactors"]} == {"Host Priya", "Arjun", "Riya"}

    # Host muting notifications stops new photo-like notifications too
    assert (
        client.put(
            f"/api/v1/groups/{occ_id}/notifications/preference",
            headers=owner_headers,
            json={"muted": True},
        ).json()["muted"]
        is True
    )
    assert (
        client.post(
            f"/api/v1/photos/{p_stage}/reactions",
            headers=editor_headers,
            json={"emoji": "❤️"},
        ).status_code
        == 200
    )
    assert (
        client.get("/api/v1/notifications", headers=owner_headers).json()["unreadCount"]
        == prev_host_unread
    )
