"""Short, plain wording shown in the app. Condensed by hand from ../data (which keeps the full text and sources).
Rule: nothing here may say more than the source does. build_data.py stops if a place has no wording."""

# In UMD's campus map data, but not within 35 m of any mark on UMD's visitor parking map (updated 9/24). Compared mark by mark on 2026-12-29.
NOT_ON_VISITOR_MAP = {"PAY-%02d" % n for n in (8, 9, 10, 11, 12, 13, 14, 15, 17, 23, 26, 31, 35, 37)}
VISITOR_MAP_NOTE = "This spot is in UMD's campus map data but not on its visitor parking map from September 2024. Check the sign."

SPECIAL = {
    **dict.fromkeys(["BB", "D", "E", "GG2"], "Permit or payment needed at all times."),
    "HP": "ADA parking only. Permit or payment needed at all times.",
    "KK": "Lot KK permit needed 7 AM to 8 PM, Monday to Friday.",
    "TV": "Lot TV permit needed 7 AM to 4 PM, Monday to Friday. A valid campus permit is needed at all other times.",
    "YC": "Lot YC permit needed 7 AM to 6 PM, Monday to Friday.",
}
NOTES = {
    "Regents Drive Garage": "Visitor parking is on the roof.",
    "Stadium Drive Garage": "Spaces are numbered. There is no separate visitor area.",
    "Union Lane Garage": "The roof level is for faculty and staff only.",
    "Terrapin Trail": "UMD's map shows a pay station here, but its visitor page does not list this garage. Check on site.",
}

CITY_PAY = "AmpPark, or ParkMobile"
CITY = dict(cost="$2 an hour", limit="Not published. Check the sign.", when="Pay Monday to Saturday, 8 AM to 10 PM. Free on Sundays and city holidays.", pay=CITY_PAY,
            ada="Placard holders may stay twice the meter limit, up to 4 hours.")
METRO_NOTE = "Pay when you leave. ParkMobile does not work for daily parking."
OCP = dict(pay="ParkMobile. Read the zone on the green sign.")
OFF = {
    "cp-garage-downtown": dict(name="Downtown Parking Garage", address="Knox Road and Yale Avenue", cost="$2 an hour",
        when="Pay Monday to Saturday, 8 AM to 10 PM. Free on Sundays and city holidays.", pay=CITY_PAY, note="The city does not publish opening hours or overnight rules. Check the sign.", ada="Free all day with a placard, but not overnight.", ev="2 chargers"),
    "cp-meters-hartwick-4300-4400": dict(name="Hartwick Road meters", address="4300 to 4400 Hartwick Road", **CITY),
    "cp-meters-baltimore-7400": dict(name="Baltimore Avenue meters", address="7400 block of Baltimore Avenue", **CITY),
    "cp-meters-lehigh-4500": dict(name="Lehigh Road meters", address="4500 block of Lehigh Road, by City Hall", **CITY),
    "cp-meters-yale-7400": dict(name="Yale Avenue meters", address="7400 block of Yale Avenue", **CITY),
    "cp-ev-city-hall": dict(name="City Hall EV charging", address="Behind City Hall, on Yale Avenue", ev="2 public chargers. Price not published.",
        note="The city does not say if the rest of this lot is public."),
    "cp-ev-dpw": dict(name="Public Works EV charging", address="9217 51st Avenue", ev="1 public charger. Price not published."),
    "wmata-e09-college-park": dict(name="College Park Metro garage", address="4101 River Road", cost="$4.95 a day. Short-term meters are $1 an hour.",
        when="Pay on weekdays. Saturdays are $0. Free on Sundays and federal holidays for Metro riders.", note=METRO_NOTE + " On SECU Stadium event days, people not riding Metro pay $15."),
    "wmata-e10-greenbelt": dict(name="Greenbelt Metro parking", address="5600 Greenbelt Metro Drive", cost="$4.95 a day for Metro riders, $8.95 for others. Short-term meters are $1 an hour.",
        when="Pay on weekdays. Saturdays are $0. Free on Sundays and federal holidays for Metro riders.", limit="12 hours at short-term meters. Up to 10 days in the multi-day area.", note=METRO_NOTE),
    "wmata-e08-hyattsville-crossing": dict(name="Hyattsville Crossing Metro parking", address="3575 East West Highway, Hyattsville", cost="$4.45 a day",
        when="Pay on weekdays. Saturdays are $0. Free on Sundays and federal holidays for Metro riders.", limit="7 hours at short-term meters", note=METRO_NOTE),
    "marc-college-park": dict(name="College Park MARC parking", address="4931 Calvert Road", cost="Paid. It uses the College Park Metro garage, so Metro prices apply.",
        note="Do not park on the streets west of the station without a resident permit. Cars there are ticketed and towed."),
    "marc-riverdale-park-town-center": dict(name="Riverdale Park MARC parking", address="6200 Rhode Island Avenue, Riverdale", cost="Free",
        note="Maryland's transit agency does not say if it is for train riders only."),
    "mncppc-lake-artemesia": dict(name="Lake Artemesia parking", address="8200 55th Avenue", cost="No fee published", when="Dawn to dusk", who="Park visitors only"),
    "mncppc-college-park-airport": dict(name="College Park Airport parking", address="1909 Corporal Frank Scott Drive", cost="No fee published", when="7 AM to 10 PM", who="Airport visitors only"),
    "hotel-umd-garage": dict(name="The Hotel at UMD garage", address="7777 Baltimore Avenue", cost="Listed at $9.99 for 1 hour, $17.99 for 2 hours and $26.16 for a day. Hotel guests pay $16 a day.",
        pay="Metropolis", ev="ChargePoint chargers, first come, first served", note="Prices can change. One listing says no overnight parking except for hotel guests."),
    "cambria-college-park-garage": dict(name="Cambria Hotel garage", address="8321 Baltimore Avenue", cost="Listed at $9.99 for 1 hour, $11.99 for 2 hours and $15.99 for a day. Hotel guests pay $12 a night.",
        pay="Metropolis", ev="Available. Number not published.", note="Prices can change. One listing says no overnight parking except for hotel guests."),
    "pmc-8400-baltimore": dict(name="8400 Baltimore Avenue lot", address="8400 Baltimore Avenue", cost="Not published", when="Open 24 hours", pay="PMC Pay website", note="Cars parked against the rules may be booted."),
    "pmc-8320-baltimore": dict(name="8320 Baltimore Avenue lot", address="8320 Baltimore Avenue", cost="Not published", when="Open 24 hours", pay="PMC Pay website"),
    "ocp-7775-7777-baltimore": dict(name="7777 Baltimore Avenue lots", address="7775 and 7777 Baltimore Avenue", cost="$10.50 a day, $124 a month or $550 a semester", **OCP),
    "ocp-university-baptist-church": dict(name="University Baptist Church lot", address="3515 Campus Drive", cost="$65 a month or $250 a semester. No daily price listed.", when="Passes work Monday to Friday only.", **OCP),
    "ocp-aviation-lot": dict(name="Aviation Lot", address="5016 Lehigh Road", cost="$55 a month or $200 a semester", **OCP),
    "ocp-4600-norwich": dict(name="4600 Norwich lot", address="4600 Norwich", cost="$125 a month or $550 a semester", **OCP),
    "ocp-hope-lutheran": dict(name="Hope Lutheran Church lot", address="4201 Guilford Drive", cost="$145 a month or $550 a semester", when="Passes work Monday to Friday only.", **OCP),
    "towneplace-suites-college-park": dict(name="TownePlace Suites lot", address="9620 Baltimore Avenue", cost="$10 a day", who="Hotel guests only", ada="Accessible and van spaces available"),
    "hampton-inn-college-park": dict(name="Hampton Inn lot", address="9670 Baltimore Avenue", cost="Free", who="Hotel guests only"),
}

# Games. The faculty/staff exemption is handled by the engine.
EVENTS = {
    "event_permit_only": "You need a game-day permit to enter. Students and visitors are sent to Lot 1. Cars with a Lot 6 resident, Lot 11 overnight or Graduate Student Access permit can stay parked, but cannot enter.",
    "vacate_by": "Commuter students and visitors must move their cars, or they will be ticketed and relocated. Use Lot 1 instead.",
}
CLOSURES = {
    "c1": "Lot C1 may close from 10 PM to 6 AM on Purple Line testing nights. No dates are posted.",
    "k3": "Purple Line testing may limit the entrance to this lot. Dates are not posted.",
    "z": "Purple Line construction affects Alumni Drive near Union Drive, and Union Drive between Alumni Drive and Campus Drive.",
}


def holiday(name):
    short = name.split(" (")[0].replace(" - University Holiday", "").replace("Break", "break").replace("Election Day 2026", "Election Day")
    return short + (" (observed)" if "earned" in name else "")
