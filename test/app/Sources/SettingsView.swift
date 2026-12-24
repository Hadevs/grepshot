import SwiftUI

struct SettingsView: View {
    @AppStorage("units") private var units = "ml"

    var body: some View {
        Form {
            Picker("Units", selection: $units) {
                Text("Millilitres").tag("ml")
                Text("Ounces").tag("oz")
            }
            Text("Water")
        }
        .navigationTitle("Settings")
    }
}
