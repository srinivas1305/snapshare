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
