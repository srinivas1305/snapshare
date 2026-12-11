"""Tests for persistent Groups (Circles), invites, member occasions, and 403 restriction."""

from datetime import UTC, datetime, timedelta

from tests.conftest import (
    make_facenet_vector,
    make_test_image_bytes,
    register_and_auth_headers,
)


def test_circle_lifecycle_group_restricted_occasions_and_strict_403(client) -> None:
    admin_headers, _ = register_and_auth_headers(client, "Rohan Kapoor", "rohan@circle.io")
    friend_headers, _ = register_and_auth_headers(client, "Ananya Verma", "ananya@circle.io")
    outsider_headers, _ = register_and_auth_headers(client, "Random Stranger", "outsider@other.io")

    # 1. Admin creates a persistent Group (Circle)
    create_res = client.post(
        "/api/v1/circles",
        headers=admin_headers,
        json={
            "name": "College Reunion Crew",
            "description": "Private weekend trips & house parties",
            "accentColor": "#b45309",
            "allowMemberOccasions": True,
        },
    )
    assert create_res.status_code == 201
    circle_detail = create_res.json()
    circle = circle_detail["circle"]
    circle_id = circle["id"]
    invite_code = circle["inviteCode"]
    assert invite_code
    assert circle["canCreateOccasion"] is True
    assert circle_detail["canCreateOccasion"] is True

    # 2. Admin creates an occasion INSIDE the Circle -> strictly restricted to the Circle
    occ_res = client.post(
        "/api/v1/occasions",
        headers=admin_headers,
        json={
            "name": "Goa Villa Weekend",
            "date": (datetime.now(UTC) + timedelta(days=2)).isoformat(),
            "durationDays": 7,
            "slideshowEnabled": True,
            "circleId": circle_id,
        },
    )
    assert occ_res.status_code == 201
    occ = occ_res.json()
    occ_id = occ["id"]
    access_code = occ["accessCode"]
    occ_invite_code = occ["groupInviteCode"]
    assert occ["circleId"] == circle_id
    assert occ["circleName"] == "College Reunion Crew"
    assert occ["groupRestricted"] is True

    # Upload 2 photos and attach a face vector so selfie scan & downloads can be verified
    up = client.post(
        f"/api/v1/occasions/{occ_id}/photos",
        headers=admin_headers,
        files=[
            ("files", ("friend.jpg", make_test_image_bytes(600, 400), "image/jpeg")),
            ("files", ("beach.jpg", make_test_image_bytes(600, 400), "image/jpeg")),
        ],
    )
    assert up.status_code == 201
    uploaded = {item["fileName"]: item["id"] for item in up.json()["uploaded"]}
    p_friend = uploaded["friend.jpg"]
    p_beach = uploaded["beach.jpg"]

    target_vec = make_facenet_vector(seed=17)
    assert (
        client.post(
            f"/api/v1/photos/{p_friend}/faces",
            headers=admin_headers,
            json={
                "faces": [
                    {"descriptor": target_vec, "x": 0.2, "y": 0.2, "width": 0.2, "height": 0.2}
                ]
            },
        ).status_code
        == 200
    )

    # 3. Outsiders (anonymous + signed-in non-member) get 403 across all occasion surfaces
    assert client.get(f"/api/v1/gallery/{access_code}").status_code == 403
    assert client.get(f"/api/v1/gallery/{access_code}", headers=outsider_headers).status_code == 403
    assert (
        client.post(
            "/api/v1/face/match",
            headers=outsider_headers,
            json={"accessCode": access_code, "descriptor": target_vec, "sensitivity": "balanced"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/gallery/{access_code}/download",
            headers=outsider_headers,
            json={"photoIds": [p_friend]},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/gallery/{access_code}/deliver",
            headers=outsider_headers,
            json={
                "photoIds": [p_friend],
                "channel": "EMAIL",
                "recipientEmail": "outsider@other.io",
            },
        ).status_code
        == 403
    )
    assert (
        client.get(
            f"/api/v1/groups/invite/{occ_invite_code}",
            headers=outsider_headers,
        ).status_code
        == 403
    )
    assert (
        client.get(f"/api/v1/groups/{occ_id}/gallery", headers=outsider_headers).status_code == 403
    )
    assert client.get(f"/api/v1/circles/{circle_id}", headers=outsider_headers).status_code == 403

    # 4. Friend previews shareable Circle invite link -> sees metadata only (not private occasions)
    preview = client.get(f"/api/v1/circles/invite/{invite_code}", headers=friend_headers)
    assert preview.status_code == 200
    preview_data = preview.json()
    assert preview_data["name"] == "College Reunion Crew"
    assert preview_data["occasionCount"] == 1
    assert "occasions" not in preview_data

    # Friend requests to join by name
    req_res = client.post(
        f"/api/v1/circles/invite/{invite_code}/request",
        headers=friend_headers,
        json={"name": "Ananya V.", "note": "From Goa crew"},
    )
    assert req_res.status_code == 200
    member_id = req_res.json()["id"]
    assert req_res.json()["status"] == "PENDING"

    # Pending friend STILL gets 403 on the occasion and empty occasions on Circle detail
    assert client.get(f"/api/v1/gallery/{access_code}", headers=friend_headers).status_code == 403
    pending_detail = client.get(f"/api/v1/circles/{circle_id}", headers=friend_headers).json()
    assert pending_detail["circle"]["myStatus"] == "PENDING"
    assert pending_detail["occasions"] == []

    # 5. Admin approves Friend
    review_res = client.post(
        f"/api/v1/circles/{circle_id}/requests/{member_id}",
        headers=admin_headers,
        json={"action": "approve"},
    )
    assert review_res.status_code == 200
    assert review_res.json()["status"] == "APPROVED"

    # 6. Approved member can now view Circle occasions, thumbnails, gallery, selfie scan,
    #    deliveries, reactions, chat, AND create another occasion inside the Circle!
    approved_detail = client.get(f"/api/v1/circles/{circle_id}", headers=friend_headers)
    assert approved_detail.status_code == 200
    detail_json = approved_detail.json()
    assert detail_json["canCreateOccasion"] is True
    assert len(detail_json["occasions"]) == 1
    group_occ_item = detail_json["occasions"][0]
    assert group_occ_item["id"] == occ_id
    assert group_occ_item["isStudioTeam"] is False
    group_media_token = group_occ_item["mediaToken"]
    assert group_media_token

    # Serve thumbnail via Circle mediaToken succeeds
    assert (
        client.get(
            f"/api/v1/photos/{p_friend}/serve?type=thumb&token={group_media_token}"
        ).status_code
        == 200
    )

    # Gallery + selfie match + delivery work for approved Circle member
    gal_res = client.get(f"/api/v1/gallery/{access_code}", headers=friend_headers)
    assert gal_res.status_code == 200
    assert gal_res.json()["groupRestricted"] is True
    assert gal_res.json()["circleId"] == circle_id

    match_res = client.post(
        "/api/v1/face/match",
        headers=friend_headers,
        json={"accessCode": access_code, "descriptor": target_vec, "sensitivity": "balanced"},
    )
    assert match_res.status_code == 200
    assert len(match_res.json()["matches"]) == 1
    match_token = match_res.json()["matchToken"]

    deliver_res = client.post(
        f"/api/v1/gallery/{access_code}/deliver",
        headers=friend_headers,
        json={
            "photoIds": [p_friend],
            "channel": "WHATSAPP",
            "token": match_token,
        },
    )
    assert deliver_res.status_code == 201
    delivery_id = deliver_res.json()["deliveryId"]
    # Outsider cannot view delivery pack of a group-restricted occasion, approved member can
    assert (
        client.get(f"/api/v1/delivery/{delivery_id}", headers=outsider_headers).status_code == 403
    )
    assert client.get(f"/api/v1/delivery/{delivery_id}", headers=friend_headers).status_code == 200

    # Group gallery, reactions & chat all work via Circle membership without per-occasion join
    grp_gal = client.get(f"/api/v1/groups/{occ_id}/gallery", headers=friend_headers)
    assert grp_gal.status_code == 200
    assert len(grp_gal.json()["photos"]) == 2
    assert grp_gal.json()["circleId"] == circle_id

    react_res = client.post(
        f"/api/v1/photos/{p_beach}/reactions",
        headers=friend_headers,
        json={"emoji": "❤️"},
    )
    assert react_res.status_code == 200

    chat_res = client.post(
        f"/api/v1/groups/{occ_id}/messages",
        headers=friend_headers,
        json={"body": "Sunset shots look amazing!"},
    )
    assert chat_res.status_code == 201
    assert chat_res.json()["senderName"] == "Ananya V."

    # Host received notification for photo like & chat message
    notifs = client.get("/api/v1/notifications", headers=admin_headers).json()["notifications"]
    assert any("Sunset shots look amazing" in n["message"] for n in notifs)
    assert any("liked beach.jpg" in n["message"] for n in notifs)

    # 7. Approved member creates an occasion inside the Circle -> Admin gets notification too
    member_occ = client.post(
        "/api/v1/occasions",
        headers=friend_headers,
        json={
            "name": "Afterparty House Night",
            "date": (datetime.now(UTC) + timedelta(days=3)).isoformat(),
            "circleId": circle_id,
        },
    )
    assert member_occ.status_code == 201
    member_occ_json = member_occ.json()
    assert member_occ_json["circleId"] == circle_id
    assert member_occ_json["groupRestricted"] is True

    # Outsider also gets 403 on member-created Circle occasion
    assert (
        client.get(
            f"/api/v1/gallery/{member_occ_json['accessCode']}", headers=outsider_headers
        ).status_code
        == 403
    )

    # 8. Removing member from Circle immediately revokes gallery, chat, and mediaToken access
    del_mem = client.delete(
        f"/api/v1/circles/{circle_id}/members/{member_id}",
        headers=admin_headers,
    )
    assert del_mem.status_code == 200
    assert client.get(f"/api/v1/gallery/{access_code}", headers=friend_headers).status_code == 403
    assert client.get(f"/api/v1/groups/{occ_id}/gallery", headers=friend_headers).status_code == 403
    assert (
        client.get(
            f"/api/v1/photos/{p_friend}/serve?type=thumb&token={group_media_token}"
        ).status_code
        == 403
    )


def test_circle_email_invites_member_creation_policy_and_public_regression(client) -> None:
    admin_headers, _ = register_and_auth_headers(client, "Meera Nair", "meera@host.io")

    # Create Circle with allowMemberOccasions=False initially
    c_res = client.post(
        "/api/v1/circles",
        headers=admin_headers,
        json={"name": "Family Vault", "allowMemberOccasions": False},
    ).json()
    circle_id = c_res["circle"]["id"]

    # Invite friend by email BEFORE they have created an account
    inv_res = client.post(
        f"/api/v1/circles/{circle_id}/invite",
        headers=admin_headers,
        json={"email": "Karan@Family.io", "name": "Karan Nair", "role": "MEMBER"},
    )
    assert inv_res.status_code == 201
    assert inv_res.json()["status"] == "INVITED"
    membership_id = inv_res.json()["id"]

    # Friend registers afterwards -> auto-links invitation to their account!
    karan_headers, _ = register_and_auth_headers(client, "Karan Nair", "karan@family.io")
    my_circles = client.get("/api/v1/circles", headers=karan_headers)
    assert my_circles.status_code == 200
    assert len(my_circles.json()["invitations"]) == 1
    assert my_circles.json()["invitations"][0]["membershipId"] == membership_id

    # Accept the email invite
    acc_res = client.post(
        f"/api/v1/circles/invitations/{membership_id}/respond",
        headers=karan_headers,
        json={"action": "accept"},
    )
    assert acc_res.status_code == 200
    assert acc_res.json()["myStatus"] == "APPROVED"
    assert acc_res.json()["canCreateOccasion"] is False

    # Because allowMemberOccasions=False and Karan is MEMBER, occasion creation returns 403
    blocked = client.post(
        "/api/v1/occasions",
        headers=karan_headers,
        json={
            "name": "Unauthorized Party",
            "date": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
            "circleId": circle_id,
        },
    )
    assert blocked.status_code == 403

    # Rotate invite code invalidates old invite code preview
    old_code = client.get(f"/api/v1/circles/{circle_id}", headers=admin_headers).json()["circle"][
        "inviteCode"
    ]
    rot = client.post(f"/api/v1/circles/{circle_id}/rotate-invite", headers=admin_headers)
    assert rot.status_code == 200
    assert rot.json()["inviteCode"] != old_code
    assert client.get(f"/api/v1/circles/invite/{old_code}").status_code == 404

    # Normal (non-Circle) occasion remains publicly accessible to anonymous guests
    public_occ = client.post(
        "/api/v1/occasions",
        headers=admin_headers,
        json={
            "name": "Open Wedding Reception",
            "date": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
        },
    ).json()
    assert public_occ["groupRestricted"] is False
    assert public_occ["circleId"] is None
    assert client.get(f"/api/v1/gallery/{public_occ['accessCode']}").status_code == 200


def test_group_occasion_invitations_rsvp_with_optional_note_and_attendees(client) -> None:
    host_headers, _ = register_and_auth_headers(client, "Rohan Kapoor", "rohan@rsvp.io")
    ananya_headers, _ = register_and_auth_headers(client, "Ananya Verma", "ananya@rsvp.io")
    kabir_headers, _ = register_and_auth_headers(client, "Kabir Mehta", "kabir@rsvp.io")
    late_headers, _ = register_and_auth_headers(client, "Maya Singh", "maya@rsvp.io")
    outsider_headers, _ = register_and_auth_headers(client, "Outsider Guest", "out@rsvp.io")

    # Host creates group and admits Ananya & Kabir before occasion creation
    c_res = client.post(
        "/api/v1/circles",
        headers=host_headers,
        json={"name": "Weekend House Crew", "allowMemberOccasions": True},
    ).json()
    circle_id = c_res["circle"]["id"]
    invite_code = c_res["circle"]["inviteCode"]

    for hdrs, name in [(ananya_headers, "Ananya V."), (kabir_headers, "Kabir M.")]:
        req = client.post(
            f"/api/v1/circles/invite/{invite_code}/request",
            headers=hdrs,
            json={"name": name},
        ).json()
        assert (
            client.post(
                f"/api/v1/circles/{circle_id}/requests/{req['id']}",
                headers=host_headers,
                json={"action": "approve"},
            ).status_code
            == 200
        )

    # Host creates an occasion inside the Group -> automatically invites approved members
    occ = client.post(
        "/api/v1/occasions",
        headers=host_headers,
        json={
            "name": "Rooftop Birthday Bash",
            "date": (datetime.now(UTC) + timedelta(days=4)).isoformat(),
            "venueName": "Skyline Lounge",
            "circleId": circle_id,
        },
    ).json()
    occ_id = occ["id"]

    # Ananya and Kabir immediately see the pending occasion invite in GET /circles & /circles/{id}
    ananya_circles = client.get("/api/v1/circles", headers=ananya_headers).json()
    assert len(ananya_circles["occasionInvitations"]) == 1
    assert ananya_circles["occasionInvitations"][0]["occasionId"] == occ_id
    assert ananya_circles["occasionInvitations"][0]["acceptedCount"] == 1

    # Host receives notification too; Ananya has Occasion Invite notification
    ananya_notifs = client.get("/api/v1/notifications", headers=ananya_headers).json()[
        "notifications"
    ]
    assert any("invited you to Rooftop Birthday Bash" in n["message"] for n in ananya_notifs)

    # Maya joins the group AFTER occasion creation -> also gets pending invite on approval
    maya_req = client.post(
        f"/api/v1/circles/invite/{invite_code}/request",
        headers=late_headers,
        json={"name": "Maya S."},
    ).json()
    client.post(
        f"/api/v1/circles/{circle_id}/requests/{maya_req['id']}",
        headers=host_headers,
        json={"action": "approve"},
    )
    maya_circles = client.get("/api/v1/circles", headers=late_headers).json()
    assert len(maya_circles["occasionInvitations"]) == 1

    # Outsider cannot inspect or RSVP to the occasion
    assert (
        client.get(f"/api/v1/occasions/{occ_id}/rsvps", headers=outsider_headers).status_code == 403
    )
    assert (
        client.post(
            f"/api/v1/occasions/{occ_id}/rsvp",
            headers=outsider_headers,
            json={"status": "ACCEPTED"},
        ).status_code
        == 403
    )

    # Ananya accepts the invite (with optional note)
    acc = client.post(
        f"/api/v1/occasions/{occ_id}/rsvp",
        headers=ananya_headers,
        json={"status": "ACCEPTED", "note": "Bringing cupcakes!"},
    )
    assert acc.status_code == 200
    acc_json = acc.json()
    assert acc_json["myStatus"] == "ACCEPTED"
    assert acc_json["acceptedCount"] == 2
    assert acc_json["pendingCount"] == 2
    assert {a["name"] for a in acc_json["attendees"]} == {"Rohan Kapoor", "Ananya V."}
    ananya_row = next(a for a in acc_json["attendees"] if a["name"] == "Ananya V.")
    assert ananya_row["note"] == "Bringing cupcakes!"

    # Pending list clears for Ananya once accepted
    assert client.get("/api/v1/circles", headers=ananya_headers).json()["occasionInvitations"] == []

    # Kabir declines WITH optional reason note; Maya declines WITHOUT any note
    dec_kabir = client.post(
        f"/api/v1/occasions/{occ_id}/rsvp",
        headers=kabir_headers,
        json={"status": "DECLINED", "note": "Out of town for work"},
    )
    assert dec_kabir.status_code == 200
    dec_maya = client.post(
        f"/api/v1/occasions/{occ_id}/rsvp",
        headers=late_headers,
        json={"status": "DECLINED"},
    )
    assert dec_maya.status_code == 200
    summary = dec_maya.json()
    assert summary["acceptedCount"] == 2
    assert summary["pendingCount"] == 0
    assert summary["declinedCount"] == 2
    kabir_entry = next(i for i in summary["invitations"] if i["name"] == "Kabir M.")
    assert kabir_entry["status"] == "DECLINED"
    assert kabir_entry["note"] == "Out of town for work"
    maya_entry = next(i for i in summary["invitations"] if i["name"] == "Maya S.")
    assert maya_entry["status"] == "DECLINED"
    assert maya_entry["note"] is None

    # Circle detail & Group gallery expose live attending roster and current user status
    detail = client.get(f"/api/v1/circles/{circle_id}", headers=kabir_headers).json()
    occ_rsvp = detail["occasions"][0]["rsvp"]
    assert occ_rsvp["myStatus"] == "DECLINED"
    assert occ_rsvp["myNote"] == "Out of town for work"
    assert occ_rsvp["acceptedCount"] == 2
    assert {a["name"] for a in occ_rsvp["attendees"]} == {"Rohan Kapoor", "Ananya V."}

    gal_rsvp = client.get(f"/api/v1/groups/{occ_id}/gallery", headers=ananya_headers).json()["rsvp"]
    assert gal_rsvp["acceptedCount"] == 2
    assert gal_rsvp["myStatus"] == "ACCEPTED"

    # Host received RSVP notifications for accept & decline with note
    host_notifs = client.get("/api/v1/notifications", headers=host_headers).json()["notifications"]
    assert any("accepted your invite to Rooftop Birthday Bash" in n["message"] for n in host_notifs)
    assert any("Out of town for work" in n["message"] for n in host_notifs)

    # Kabir changes his mind later and accepts -> moves cleanly into attending list!
    upd = client.post(
        f"/api/v1/occasions/{occ_id}/rsvp",
        headers=kabir_headers,
        json={"status": "ACCEPTED"},
    ).json()
    assert upd["acceptedCount"] == 3
    assert upd["declinedCount"] == 1
    assert {a["name"] for a in upd["attendees"]} == {"Rohan Kapoor", "Ananya V.", "Kabir M."}


def test_unified_circle_chat_and_occasion_invite_cards_and_mute(client) -> None:
    host_headers, _ = register_and_auth_headers(client, "Rohan Kapoor", "rohan-chat@circle.io")
    friend_headers, friend_user = register_and_auth_headers(
        client, "Ananya V.", "ananya-chat@circle.io"
    )
    outsider_headers, _ = register_and_auth_headers(client, "Stranger X", "stranger@other.io")

    # 1. Create a Circle and approve Ananya as a member
    c_res = client.post(
        "/api/v1/circles",
        headers=host_headers,
        json={"name": "Weekend Travelers", "allowMemberOccasions": True},
    )
    assert c_res.status_code == 201
    circle = c_res.json()["circle"]
    circle_id = circle["id"]
    invite_code = circle["inviteCode"]

    req_res = client.post(
        f"/api/v1/circles/invite/{invite_code}/request",
        headers=friend_headers,
        json={"name": "Ananya V."},
    )
    assert req_res.status_code == 200
    member_id = req_res.json()["id"]
    assert (
        client.post(
            f"/api/v1/circles/{circle_id}/requests/{member_id}",
            headers=host_headers,
            json={"action": "approve"},
        ).status_code
        == 200
    )

    # 2. Creating an occasion automatically drops a creative OCCASION_INVITE card into Group chat
    occ_res = client.post(
        "/api/v1/occasions",
        headers=host_headers,
        json={
            "name": "Pondicherry Sunrise Trip",
            "date": (datetime.now(UTC) + timedelta(days=3)).isoformat(),
            "durationDays": 5,
            "venueName": "Promenade Beach Villa",
            "circleId": circle_id,
        },
    )
    assert occ_res.status_code == 201
    occ = occ_res.json()
    occ_id = occ["id"]

    # Outsider cannot read or post in Circle chat
    assert (
        client.get(f"/api/v1/circles/{circle_id}/messages", headers=outsider_headers).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/circles/{circle_id}/messages",
            headers=outsider_headers,
            json={"body": "Hello"},
        ).status_code
        == 403
    )

    chat_res = client.get(f"/api/v1/circles/{circle_id}/messages", headers=friend_headers)
    assert chat_res.status_code == 200
    chat_data = chat_res.json()
    assert chat_data["circleId"] == circle_id
    assert len(chat_data["messages"]) == 1
    invite_msg = chat_data["messages"][0]
    assert invite_msg["messageType"] == "OCCASION_INVITE"
    assert invite_msg["occasion"] is not None
    assert invite_msg["occasion"]["id"] == occ_id
    assert invite_msg["occasion"]["name"] == "Pondicherry Sunrise Trip"
    assert invite_msg["occasion"]["venueName"] == "Promenade Beach Villa"
    assert invite_msg["occasion"]["rsvp"]["myStatus"] == "PENDING"
    assert invite_msg["occasion"]["rsvp"]["acceptedCount"] == 1

    # 3. Friend accepts RSVP -> OCCASION_INVITE card reflects updated roster
    assert (
        client.post(
            f"/api/v1/occasions/{occ_id}/rsvp",
            headers=friend_headers,
            json={"status": "ACCEPTED"},
        ).status_code
        == 200
    )
    updated_chat = client.get(
        f"/api/v1/circles/{circle_id}/messages", headers=friend_headers
    ).json()
    updated_invite = updated_chat["messages"][0]
    assert updated_invite["occasion"]["rsvp"]["myStatus"] == "ACCEPTED"
    assert updated_invite["occasion"]["rsvp"]["acceptedCount"] == 2
    assert {a["name"] for a in updated_invite["occasion"]["rsvp"]["attendees"]} == {
        "Rohan Kapoor",
        "Ananya V.",
    }

    # 4. Posting text messages creates CIRCLE_CHAT notifications pointing to /circles/{id}?tab=chat
    post_res = client.post(
        f"/api/v1/circles/{circle_id}/messages",
        headers=host_headers,
        json={"body": "Car leaves at 6am sharp!"},
    )
    assert post_res.status_code == 201
    text_msg = post_res.json()
    assert text_msg["messageType"] == "TEXT"
    assert text_msg["body"] == "Car leaves at 6am sharp!"

    notifs = client.get("/api/v1/notifications", headers=friend_headers).json()["notifications"]
    chat_notifs = [n for n in notifs if n["triggerType"] == "CIRCLE_CHAT"]
    assert len(chat_notifs) >= 1
    assert chat_notifs[0]["circleId"] == circle_id
    assert chat_notifs[0]["targetUrl"] == f"/circles/{circle_id}?tab=chat"

    # Mark single CircleNotification read and verify readAt is populated
    mark_res = client.patch(
        f"/api/v1/notifications/{chat_notifs[0]['id']}/read", headers=friend_headers
    )
    assert mark_res.status_code == 200
    assert mark_res.json()["readAt"] is not None

    # 5. Muting the Circle suppresses future CIRCLE_CHAT notifications for that user
    mute_put = client.put(
        f"/api/v1/circles/{circle_id}/notifications/preference",
        headers=friend_headers,
        json={"muted": True},
    )
    assert mute_put.status_code == 200
    assert mute_put.json() == {"circleId": circle_id, "muted": True}

    mute_get = client.get(
        f"/api/v1/circles/{circle_id}/notifications/preference", headers=friend_headers
    )
    assert mute_get.status_code == 200
    assert mute_get.json()["muted"] is True

    before_count = len(
        [
            n
            for n in client.get("/api/v1/notifications", headers=friend_headers).json()[
                "notifications"
            ]
            if n["triggerType"] == "CIRCLE_CHAT"
        ]
    )
    assert (
        client.post(
            f"/api/v1/circles/{circle_id}/messages",
            headers=host_headers,
            json={"body": "Anyone bringing sunglasses?"},
        ).status_code
        == 201
    )
    after_count = len(
        [
            n
            for n in client.get("/api/v1/notifications", headers=friend_headers).json()[
                "notifications"
            ]
            if n["triggerType"] == "CIRCLE_CHAT"
        ]
    )
    assert after_count == before_count

    # Unmute works and read-all clears any unread circle notifications
    assert (
        client.put(
            f"/api/v1/circles/{circle_id}/notifications/preference",
            headers=friend_headers,
            json={"muted": False},
        ).json()["muted"]
        is False
    )
    msg3 = client.post(
        f"/api/v1/circles/{circle_id}/messages",
        headers=host_headers,
        json={"body": "Unmuted test check"},
    ).json()
    assert client.post("/api/v1/notifications/read-all", headers=friend_headers).status_code == 200
    assert client.get("/api/v1/notifications", headers=friend_headers).json()["unreadCount"] == 0

    # 6. Author deletes message cleanly; Circle summary exposes accurate messageCount
    friend_post = client.post(
        f"/api/v1/circles/{circle_id}/messages",
        headers=friend_headers,
        json={"body": "Count me in!"},
    ).json()
    assert friend_post["userId"] == friend_user["user"]["id"]
    assert friend_post["senderName"] == "Ananya V."
    assert friend_post["isMine"] is True
    assert friend_post["canDelete"] is True
    # Non-admin member cannot delete host's message
    assert (
        client.delete(
            f"/api/v1/circles/{circle_id}/messages/{msg3['id']}",
            headers=friend_headers,
        ).status_code
        == 403
    )
    # Author can delete own message
    del_res = client.delete(
        f"/api/v1/circles/{circle_id}/messages/{friend_post['id']}",
        headers=friend_headers,
    )
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] is True

    circles_list = client.get("/api/v1/circles", headers=host_headers).json()["circles"]
    assert circles_list[0]["messageCount"] >= 3
