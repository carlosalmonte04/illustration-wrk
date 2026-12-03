const path = require("path");
const CssMinimizerPlugin = require("css-minimizer-webpack-plugin");
const HtmlMinimizerPlugin = require("html-minimizer-webpack-plugin");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const TerserPlugin = require("terser-webpack-plugin");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");

module.exports = {
  mode: "production",
  entry: {
    main: [
      "./static/sketch.js",
      "./static/track-interactions.js",
      "./static/site.js",
    ],
  },
  output: {
    path: path.resolve(__dirname, "dist"),
    filename: "static/[name].[contenthash].js",
    clean: true,
  },
  optimization: {
    minimize: true,
    minimizer: [
      new TerserPlugin({
        extractComments: false,
        terserOptions: {
          compress: {
            passes: 3,
            drop_console: true,
            drop_debugger: true,
            pure_getters: true,
            ecma: 2020,
          },
          mangle: true,
          format: {
            comments: false,
            ecma: 2020,
          },
        },
      }),
      new CssMinimizerPlugin({
        minimizerOptions: {
          preset: [
            "default",
            {
              discardComments: { removeAll: true },
            },
          ],
        },
      }),
      new HtmlMinimizerPlugin({
        minimizerOptions: {
          collapseBooleanAttributes: true,
          collapseWhitespace: true,
          conservativeCollapse: false,
          decodeEntities: true,
          html5: true,
          keepClosingSlash: true,
          minifyCSS: {
            level: 2,
          },
          minifyJS: true,
          minifyURLs: false,
          removeAttributeQuotes: true,
          removeComments: true,
          removeEmptyAttributes: false,
          removeRedundantAttributes: true,
          removeScriptTypeAttributes: true,
          removeStyleLinkTypeAttributes: true,
          sortAttributes: true,
          sortClassName: true,
          useShortDoctype: true,
        },
      }),
    ],
  },
  module: {
    rules: [
      {
        test: /\.html$/i,
        loader: "html-loader",
      },
      {
        test: /\.png|\.css$/i,
        type: "asset/resource",
        generator: {
          filename: "static/[name].[hash][ext]",
        },
      },
    ],
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: "./index.html",
      minify: false,
    }),
    new MiniCssExtractPlugin({
      filename: "static/[name].[contenthash].css",
    }),
  ],
};
