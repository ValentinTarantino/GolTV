import { matchWatchUrl } from "@/lib/match-watch-url";

it("includes fixture context and the preferred player in watch links", () => {
  expect(
    matchWatchUrl({
      id: 782816669,
      _preferredPlayer: "6",
      homeTeam: { name: "Leeds United" },
      awayTeam: { name: "Everton" },
      league: { name: "Premier League" },
    })
  ).toBe(
    "/watch/782816669?player=6&home=Leeds+United&away=Everton&league=Premier+League"
  );
});
